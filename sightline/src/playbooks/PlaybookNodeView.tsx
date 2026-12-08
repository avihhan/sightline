import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { PlaybookNodeStatus, PlaybookKind } from '@shared/playbooks';
import { kindStyle } from './blockColor';

export type PlaybookNodeData = {
  name: string;
  summary: string;
  category: string;
  kind: PlaybookKind;
  status: PlaybookNodeStatus;
  issue?: string;
};

const STATUS_LABEL: Record<PlaybookNodeStatus, string> = {
  'not-started': 'Not started',
  waiting: 'Waiting',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Cancelled',
  'not-compared': 'Not compared',
};

export function PlaybookNodeView({ data }: NodeProps<Node<PlaybookNodeData>>) {
  return (
    <div className={`playbook-node ${data.status}${data.issue ? ' invalid' : ''}`} style={kindStyle(data.kind)} title={data.issue}>
      <Handle type="target" position={Position.Left} />
      <div className="playbook-node-top">
        <span className="playbook-node-category">{data.category}</span>
        <span className={`playbook-status ${data.status}`}>
          {data.status === 'running' ? <span className="playbook-spinner" /> : null}
          {STATUS_LABEL[data.status]}
        </span>
      </div>
      <strong>{data.name}</strong>
      <p>{data.summary}</p>
      {data.issue?.includes('not connected') ? <p className="playbook-node-issue">Not connected</p> : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

export const playbookNodeTypes = { playbook: PlaybookNodeView };
