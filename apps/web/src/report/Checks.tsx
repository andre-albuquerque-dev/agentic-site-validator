import type { Report } from '@agentic-site-validator/engine';
import { Chip, Section } from '../components/ui.tsx';
import { DEVICE_LABEL, deviceName } from '../lib/format.ts';
import { byCharacteristic, checkRows, deviceMatrix, type CheckRow } from '../lib/report-views.ts';

const CHARACTERISTIC_LABEL: Record<string, string> = {
  'functional suitability': 'Functional suitability',
  'performance efficiency': 'Performance efficiency',
  compatibility: 'Compatibility',
  'interaction capability': 'Interaction capability',
  reliability: 'Reliability',
  security: 'Security',
  maintainability: 'Maintainability',
  flexibility: 'Flexibility',
  safety: 'Safety',
  other: 'Other',
};

function Oracle({ row }: { row: CheckRow }) {
  return row.oracle.url ? (
    <a className="cite" href={row.oracle.url} rel="noreferrer noopener" target="_blank">
      {row.oracle.label}
    </a>
  ) : (
    <span className="cite">{row.oracle.label}</span>
  );
}

function devicesText(row: CheckRow): string {
  if (row.devices.length === 0) return 'Once';
  if (row.devices.length === 1) return deviceName(row.devices[0]?.id ?? '');
  const bad = row.devices.filter((d) => d.status === row.status).length;
  return `${bad} of ${row.devices.length}`;
}

function CheckTable({ rows }: { rows: CheckRow[] }) {
  return (
    <div className="scroll">
      <table className="table" style={{ minWidth: 1040 }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: '22%' }}>
              Check
            </th>
            <th scope="col" style={{ width: '26%' }}>
              Standard or oracle
            </th>
            <th scope="col" style={{ width: '11%' }}>
              Result
            </th>
            <th scope="col" style={{ width: '25%' }}>
              Measured
            </th>
            <th scope="col" style={{ width: '8%' }}>
              Devices
            </th>
            <th scope="col" style={{ width: '8%' }}>
              Confidence
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.checkId} id={row.checkId}>
              <th scope="row">
                {row.title}
                <div className="small note mono">{row.checkId}</div>
              </th>
              <td>
                <Oracle row={row} />
              </td>
              <td>
                <Chip kind={row.status} />
              </td>
              <td>{row.measured}</td>
              <td>{devicesText(row)}</td>
              <td>{row.confidence ?? 'n/a'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The checklist grouped by ISO/IEC 25010:2023 characteristic; groups with failures first, passes in a disclosure. */
export function Checks({ report }: { report: Report }) {
  const rows = checkRows(report);
  if (rows.length === 0) return null;
  return (
    <Section
      title="Checkpoints"
      note={`${rows.length} checks, failures first, each with its oracle`}
      id="checks"
    >
      {byCharacteristic(rows).map((group) => {
        const open = group.rows.filter((r) => r.status !== 'passed' && r.status !== 'not-applicable');
        const closed = group.rows.filter((r) => r.status === 'passed' || r.status === 'not-applicable');
        return (
          <div className="stack" key={group.characteristic}>
            <h3>
              {CHARACTERISTIC_LABEL[group.characteristic]}{' '}
              <span className="note small">
                {group.counts.failed} failed, {group.counts.review} for review, {group.counts.passed} passed
              </span>
            </h3>
            {open.length > 0 && <CheckTable rows={open} />}
            {closed.length > 0 && (
              <details>
                <summary>{closed.length} passed or not applicable</summary>
                <CheckTable rows={closed} />
              </details>
            )}
          </div>
        );
      })}
    </Section>
  );
}

/** One row per check that ran on several devices: a full row is a global cause, a partial one a breakpoint (docs/DEVICES.md). */
export function Devices({ report }: { report: Report }) {
  const matrix = deviceMatrix(checkRows(report));
  if (matrix.rows.length === 0) return null;
  return (
    <Section
      title="Devices"
      note="A row that fails everywhere has one global cause; a partial row is a breakpoint problem"
      id="devices"
    >
      <div className="scroll">
        <table className="table matrix" style={{ minWidth: 200 + matrix.devices.length * 120 }}>
          <thead>
            <tr>
              <th scope="col">Check</th>
              {matrix.devices.map((d) => (
                <th scope="col" key={d}>
                  {DEVICE_LABEL[d]?.name ?? d}
                  <br />
                  <span style={{ fontWeight: 400 }}>{DEVICE_LABEL[d]?.engine ?? ''}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.checkId}>
                <th scope="row">{row.title}</th>
                {row.cells.map((cell, i) => (
                  <td key={matrix.devices[i]}>
                    {cell ? <Chip kind={cell} /> : <span className="note">not run</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
