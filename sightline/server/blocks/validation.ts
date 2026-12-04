import { expect, type Locator, type Page } from '@playwright/test';
import { describeValidation } from '../../shared/blocks.ts';
import type { ValidationBlock } from '../../shared/types.ts';
import { cleanError, locate } from './locator.ts';

export type ValidationOutcome = {
  passed: boolean;
  expected: string;
  actual: string;
  reason?: string;
};

const DIALOGS = '[role="dialog"], [role="alertdialog"], dialog[open]';
const LOADING = '[aria-busy="true"], [role="progressbar"], .spinner, .loader, .loading, [data-loading="true"]';
const PEEK = { timeout: 1_000 };

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function trimPath(path: string) {
  const withSlash = path.startsWith('/') ? path : `/${path}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
}

function quote(text: string | null | undefined, limit = 120) {
  if (text == null) return 'nothing';
  const flat = text.replace(/\s+/g, ' ').trim();
  return `“${flat.length > limit ? `${flat.slice(0, limit)}…` : flat}”`;
}

function required(locator: Locator | null) {
  if (!locator) throw new Error('This check needs an element to look at.');
  return locator;
}

async function assert(page: Page, block: ValidationBlock, target: Locator | null) {
  const timeout = block.timeoutMs;
  const check = expect.configure({ timeout });
  const value = block.value;

  switch (block.validation) {
    case 'visibility':
      if (block.condition === 'hidden') await check(required(target).filter({ visible: true })).toHaveCount(0);
      else await check(required(target).first()).toBeVisible();
      return;

    case 'url':
      switch (block.condition) {
        case 'path-is':
          await expect
            .poll(() => trimPath(new URL(page.url()).pathname), { timeout, message: `URL path should be ${trimPath(value)}` })
            .toBe(trimPath(value));
          return;
        case 'equals':
          await check(page).toHaveURL(new URL(value, page.url()).href);
          return;
        case 'matches':
          await check(page).toHaveURL(new RegExp(value));
          return;
        case 'not-contains':
          await check(page).not.toHaveURL(new RegExp(escapeRegExp(value)));
          return;
        default:
          await check(page).toHaveURL(new RegExp(escapeRegExp(value)));
          return;
      }

    case 'text':
      switch (block.condition) {
        case 'equals':
          await check(required(target).first()).toHaveText(value);
          return;
        case 'absent':
          if (target) await check(target.first()).not.toContainText(value);
          else await check(page.getByText(value).filter({ visible: true })).toHaveCount(0);
          return;
        default:
          if (target) await check(target.first()).toContainText(value);
          else await check(page.getByText(value).filter({ visible: true }).first()).toBeVisible();
          return;
      }

    case 'app-state':
      switch (block.condition) {
        case 'expanded':
          await check(required(target).first()).toHaveAttribute('aria-expanded', 'true');
          return;
        case 'collapsed':
          await check(required(target).first()).not.toHaveAttribute('aria-expanded', 'true');
          return;
        case 'dialog-open':
          await check((target ?? page.locator(DIALOGS)).filter({ visible: true }).first()).toBeVisible();
          return;
        case 'dialog-closed':
          await check((target ?? page.locator(DIALOGS)).filter({ visible: true })).toHaveCount(0);
          return;
        case 'loading-finished':
          await check((target ?? page.locator(LOADING)).filter({ visible: true })).toHaveCount(0);
          return;
        case 'attribute-equals':
          await check(required(target).first()).toHaveAttribute(block.key, value);
          return;
        case 'count-equals':
          await check(required(target)).toHaveCount(Number(value));
          return;
        case 'query-param-equals':
          await expect
            .poll(() => new URL(page.url()).searchParams.get(block.key), {
              timeout,
              message: `URL parameter ${block.key} should be ${value}`,
            })
            .toBe(value);
          return;
        case 'storage-equals':
          await expect
            .poll(
              () =>
                page.evaluate(
                  (key) => window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key),
                  block.key,
                ),
              { timeout, message: `Stored value ${block.key} should be ${value}` },
            )
            .toBe(value);
          return;
      }
      throw new Error(`Unknown application state “${block.condition}”.`);

    case 'element-state': {
      const element = required(target).first();
      switch (block.condition) {
        case 'enabled':
          await check(element).toBeEnabled();
          return;
        case 'disabled':
          await check(element).toBeDisabled();
          return;
        case 'checked':
          await check(element).toBeChecked();
          return;
        case 'unchecked':
          await check(element).toBeChecked({ checked: false });
          return;
        case 'editable':
          await check(element).toBeEditable();
          return;
        case 'focused':
          await check(element).toBeFocused();
          return;
        case 'value-equals':
          await check(element).toHaveValue(value);
          return;
        case 'selected':
          await expect
            .poll(
              async () => {
                if ((await element.count()) === 0) return 'missing';
                return element.evaluate((node) => {
                  const selected = (node as HTMLOptionElement).selected === true;
                  const aria = ['aria-selected', 'aria-pressed', 'aria-checked'].some(
                    (name) => node.getAttribute(name) === 'true',
                  );
                  const current = node.getAttribute('aria-current');
                  return selected || aria || (current !== null && current !== 'false');
                });
              },
              { timeout, message: 'Element should be selected' },
            )
            .toBe(true);
          return;
      }
      throw new Error(`Unknown element state “${block.condition}”.`);
    }
  }
}

async function visibleCount(locator: Locator) {
  return locator.filter({ visible: true }).count();
}

async function describeElement(locator: Locator | null) {
  if (!locator) return 'No element was chosen.';
  const total = await locator.count();
  if (total === 0) return 'No matching element is on the page.';
  const shown = await visibleCount(locator);
  if (shown === 0) return `${total === 1 ? 'The element is' : `${total} matching elements are`} on the page but hidden.`;
  return `${shown} matching element${shown === 1 ? ' is' : 's are'} visible.`;
}

async function observe(page: Page, block: ValidationBlock, target: Locator | null): Promise<string> {
  const first = target?.first() ?? null;
  const exists = first ? (await first.count()) > 0 : false;

  switch (block.validation) {
    case 'visibility':
      return describeElement(target);

    case 'url': {
      const url = new URL(page.url());
      return block.condition === 'path-is' ? `URL path is “${trimPath(url.pathname)}”.` : `URL is ${url.href}`;
    }

    case 'text': {
      if (target) {
        if (!exists) return 'No matching element is on the page.';
        return `Element text is ${quote(await first!.innerText(PEEK).catch(() => first!.textContent(PEEK)))}.`;
      }
      const matches = await visibleCount(page.getByText(block.value));
      return matches === 0
        ? `“${block.value}” is not visible on the page.`
        : `“${block.value}” is visible ${matches} time${matches === 1 ? '' : 's'}.`;
    }

    case 'app-state':
      switch (block.condition) {
        case 'expanded':
        case 'collapsed': {
          if (!exists) return 'No matching element is on the page.';
          const state = await first!.getAttribute('aria-expanded', PEEK);
          return state === null ? 'The element has no aria-expanded attribute.' : `aria-expanded is “${state}”.`;
        }
        case 'dialog-open':
        case 'dialog-closed': {
          const open = await visibleCount(target ?? page.locator(DIALOGS));
          return open === 0 ? 'No modal is open.' : `${open} modal${open === 1 ? ' is' : 's are'} open.`;
        }
        case 'loading-finished': {
          const busy = await visibleCount(target ?? page.locator(LOADING));
          return busy === 0 ? 'No loading indicator is visible.' : `${busy} loading indicator${busy === 1 ? ' is' : 's are'} still visible.`;
        }
        case 'attribute-equals': {
          if (!exists) return 'No matching element is on the page.';
          const actual = await first!.getAttribute(block.key, PEEK);
          return actual === null ? `The element has no ${block.key} attribute.` : `${block.key} is “${actual}”.`;
        }
        case 'count-equals': {
          const total = target ? await target.count() : 0;
          return `Found ${total} matching element${total === 1 ? '' : 's'}.`;
        }
        case 'query-param-equals': {
          const actual = new URL(page.url()).searchParams.get(block.key);
          return actual === null ? `URL has no “${block.key}” parameter.` : `“${block.key}” is “${actual}”.`;
        }
        case 'storage-equals': {
          const actual = await page.evaluate(
            (key) => window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key),
            block.key,
          );
          return actual === null ? `Nothing is stored under “${block.key}”.` : `“${block.key}” is ${quote(actual, 80)}.`;
        }
      }
      return 'Could not read the application state.';

    case 'element-state': {
      if (!exists) return 'No matching element is on the page.';
      const element = first!;
      const facts: string[] = [];
      facts.push((await element.isEnabled(PEEK).catch(() => true)) ? 'enabled' : 'disabled');
      const checked = await element.isChecked(PEEK).catch(() => null);
      if (checked !== null) facts.push(checked ? 'checked' : 'not checked');
      if (block.condition === 'editable') {
        facts.push((await element.isEditable(PEEK).catch(() => false)) ? 'editable' : 'not editable');
      }
      if (block.condition === 'focused') {
        const focused = await element.evaluate((node) => node === document.activeElement).catch(() => false);
        facts.push(focused ? 'focused' : 'not focused');
      }
      if (block.condition === 'selected') {
        const selected = await element
          .evaluate((node) =>
            ['aria-selected', 'aria-pressed', 'aria-checked'].some((name) => node.getAttribute(name) === 'true') ||
            (node as HTMLOptionElement).selected === true,
          )
          .catch(() => false);
        facts.push(selected ? 'selected' : 'not selected');
      }
      if (block.condition === 'value-equals') {
        const value = await element.inputValue(PEEK).catch(() => null);
        facts.push(value === null ? 'has no value' : `value is ${quote(value, 80)}`);
      }
      return `The element is ${facts.join(', ')}.`;
    }
  }
}

export async function runValidation(page: Page, block: ValidationBlock): Promise<ValidationOutcome> {
  const expected = describeValidation(block);
  const target = block.target ? locate(page, block.target) : null;
  try {
    await assert(page, block, target);
    const actual = await observe(page, block, target).catch(() => 'Matched.');
    return { passed: true, expected, actual };
  } catch (error) {
    const actual = await observe(page, block, target).catch(() => 'Could not read the page after the check failed.');
    return { passed: false, expected, actual, reason: cleanError(error) };
  }
}
