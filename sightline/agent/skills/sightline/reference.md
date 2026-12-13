# Sightline playbook format

Compact JSON the agent writes. Sightline turns it into canvas blocks. `name`, `startUrl` (absolute), and `expectedOutput` are required. `description` is optional. `routes` is an optional list of paths this playbook covers, such as `/` or `/#skills`. CI runs the playbook when a changed file maps to one of those paths. An empty list means CI does not select it. `account` is the name or id of an account that already exists; Sightline puts Login first. Do not put a password in the file.

Login reuses the saved session and pauses if a person has to finish signing in. `trunk` runs once after that. Each branch then runs from that fork, in order. A trunk step with no `onFailure` stops. A branch step with no `onFailure` continues. `timeoutMs` and `delayMs` are optional milliseconds.

Targets, when a step needs one:

| Shape | Finds |
| --- | --- |
| `{ "role": "button", "name": "Save", "exact": true }` | Accessible role and name. `exact` defaults to true. Set `exact` to false for a partial name. |
| `{ "text": "Welcome" }` | Visible text |
| `{ "label": "Email" }` | Field label |
| `{ "placeholder": "Search" }` | Placeholder |
| `{ "testid": "save" }` | `data-testid` |
| `{ "css": "form .submit" }` | CSS selector |

Roles include `button`, `link`, `heading`, `textbox`, `checkbox`, `radio`, `combobox`, `listbox`, `option`, `menu`, `menuitem`, `tab`, `dialog`, `alert`, `status`, `navigation`, `region`, `row`, `cell`, `img`.

## Steps

Interaction: `{ "do": "click|fill|select|check|uncheck|hover|press|navigate|save-text", "target": {}, "value": "", "timeoutMs": 10000, "delayMs": 0, "onFailure": "continue" }`

- `click`, `fill`, `select`, `check`, `uncheck`, `hover`, and `save-text` need a target. `fill` types `value` (it may be empty). `select` needs the option text. `press` needs `value` (the key, such as `Enter`); the target is optional. `navigate` needs `value` (a path or URL) and no target. `save-text` stores the element's text under `value` for a later `{{name}}`.

Check: `{ "check": "visibility|url|text|app-state|element-state", "condition": "", "target": {}, "key": "", "value": "" }`

| check | condition | target | value / key |
| --- | --- | --- | --- |
| visibility | `visible`, `hidden` | required | |
| url | `contains`, `path-is`, `equals`, `matches`, `not-contains` | none | `value` is the path, URL, or pattern |
| text | `contains`, `absent` | optional (empty searches the page) | `value` is the text |
| text | `equals` | required | `value` is the exact text |
| app-state | `expanded`, `collapsed` | required | the control |
| app-state | `dialog-open`, `dialog-closed`, `loading-finished` | optional | empty means any dialog, or any spinner |
| app-state | `attribute-equals` | required | `key` attribute, `value` expected |
| app-state | `count-equals` | required | `value` is the number of matches |
| app-state | `query-param-equals` | none | `key` parameter, `value` expected |
| app-state | `storage-equals` | none | `key` storage key, `value` expected |
| element-state | `enabled`, `disabled`, `checked`, `unchecked`, `selected`, `editable`, `focused` | required | |
| element-state | `value-equals` | required | `value` is the field value |

Wait: `{ "wait": 1000 }` pauses that many milliseconds.

Visual (Percy; `PERCY_TOKEN` must be set in `sightline/.env`): `{ "visual": "snapshot-name", "target": {}, "caption": "optional" }`. `target` limits the snapshot to that element.

## Routes

One branch per page the map returned. Headings and controls must be ones the map listed.

```json
{
  "name": "Main routes",
  "startUrl": "https://app.example.com",
  "expectedOutput": "Every main route loads and shows its heading",
  "trunk": [],
  "branches": [
    {
      "name": "Pricing",
      "steps": [
        { "do": "navigate", "value": "/pricing" },
        { "check": "url", "condition": "path-is", "value": "/pricing" },
        { "check": "visibility", "condition": "visible", "target": { "role": "heading", "name": "Plans" } }
      ]
    }
  ]
}
```

## Search field

Fill only a field the map reported, then press Enter. Check the URL and the query parameter.

```json
{
  "name": "Search",
  "startUrl": "https://app.example.com",
  "expectedOutput": "Search keeps the query in the URL",
  "trunk": [],
  "branches": [
    {
      "name": "Search plans",
      "steps": [
        { "do": "fill", "target": { "role": "textbox", "name": "Search" }, "value": "pro" },
        { "do": "press", "value": "Enter" },
        { "check": "url", "condition": "contains", "value": "pro" },
        { "check": "app-state", "condition": "query-param-equals", "key": "q", "value": "pro" }
      ]
    }
  ]
}
```

Use `{ "placeholder": "Search" }` when the map's field says `targetBy` is `placeholder`.

## Modal

```json
{
  "name": "Invite dialog",
  "startUrl": "https://app.example.com/team",
  "expectedOutput": "Invite opens a dialog",
  "trunk": [],
  "branches": [
    {
      "name": "Open invite",
      "steps": [
        { "do": "click", "target": { "role": "button", "name": "Invite" } },
        { "check": "app-state", "condition": "dialog-open" },
        { "check": "visibility", "condition": "visible", "target": { "role": "heading", "name": "Invite a member" } }
      ]
    }
  ]
}
```

Leave the dialog target off to accept any dialog. Pass `{ "role": "dialog", "name": "Invite a member" }` when the name is known.

## Form

```json
{
  "name": "Create label",
  "startUrl": "https://app.example.com/labels",
  "expectedOutput": "A new label is listed",
  "trunk": [],
  "branches": [
    {
      "name": "Add label",
      "steps": [
        { "do": "fill", "target": { "label": "Name" }, "value": "Priority" },
        { "do": "select", "target": { "label": "Color" }, "value": "Red" },
        { "do": "click", "target": { "role": "button", "name": "Create" } },
        { "check": "text", "condition": "contains", "value": "Priority" }
      ]
    }
  ]
}
```

## Signed-in playbook

`account` must already exist. The trunk runs once after Login. Branches run after the trunk.

```json
{
  "name": "Admin home",
  "startUrl": "https://app.example.com",
  "expectedOutput": "The staging admin lands on the dashboard",
  "account": "Staging admin",
  "description": "Smoke test for the signed-in home page",
  "trunk": [
    { "check": "visibility", "condition": "visible", "target": { "role": "navigation", "name": "Main" } }
  ],
  "branches": [
    {
      "name": "Dashboard",
      "steps": [
        { "do": "navigate", "value": "/dashboard" },
        { "check": "url", "condition": "path-is", "value": "/dashboard" },
        { "check": "text", "condition": "contains", "target": { "role": "heading", "name": "Dashboard" }, "value": "Dashboard" }
      ]
    }
  ]
}
```

## Visual snapshot

Percy compares the region. Without `PERCY_TOKEN` the step cannot run.

```json
{
  "name": "Pricing snapshot",
  "startUrl": "https://app.example.com",
  "expectedOutput": "The pricing table matches the snapshot",
  "trunk": [],
  "branches": [
    {
      "name": "Pricing",
      "steps": [
        { "do": "navigate", "value": "/pricing" },
        { "check": "visibility", "condition": "visible", "target": { "role": "heading", "name": "Plans" } },
        { "visual": "pricing-table", "target": { "role": "region", "name": "Plans" }, "caption": "Plan table" }
      ]
    }
  ]
}
```
