/** Saving the report: the reader picks PDF or HTML. The file is written in the language it is read in. */
import { useRef, useState } from 'react';
import { AUTHOR } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { api, type Report, type ReportSummary } from '../lib/api.ts';
import { shortUrl } from '../lib/format.ts';

type Format = 'pdf' | 'html';
const FORMATS: readonly Format[] = ['pdf', 'html'];

/** The site as part of a file's name. */
const fileSafe = (url: string) =>
  shortUrl(url)
    .split('/')[0]
    ?.replace(/[^\w.-]+/g, '-') ?? 'site';

interface Saved {
  report: Report;
  deletesAt?: string | undefined;
  previous?: ReportSummary | undefined;
}

function useSave({ report, deletesAt, previous }: Saved): (format: Format) => Promise<void> {
  const copy = useCopy();
  const { ui } = copy;
  return async (format) => {
    // The renderer, the stylesheet and the fonts load on the first export only: most visits never export.
    const [{ download, reportHtml }, { default: css }, { FONT_FACES }] = await Promise.all([
      import('./export-html.tsx'),
      import('../styles/app.css?inline'),
      import('../styles/fonts-inline.ts'),
    ]);
    const html = reportHtml({ report, copy, css: `${FONT_FACES}\n${css}`, deletesAt, previous });
    const file =
      format === 'html'
        ? new Blob([html], { type: 'text/html' })
        : await api.pdf(html, {
            author: `${ui.footer.by} ${AUTHOR}`,
            page: ui.report.page('{n}', '{total}'),
          });
    download(ui.report.fileName(fileSafe(report.url), report.startedAt.slice(0, 10), format), file);
  };
}

/** The question over the page, and the function that asks it. */
export function useSaveDialog(saved: Saved) {
  const { ui } = useCopy();
  const { saveAs } = ui.report;
  const save = useSave(saved);
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const pick = async (format: Format) => {
    setState('busy');
    try {
      await save(format);
      setState('ready');
      dialog.current?.close();
    } catch {
      setState('failed');
    }
  };
  const ask = () => {
    setState((s) => (s === 'busy' ? s : 'ready'));
    dialog.current?.showModal();
  };
  const element = (
    <dialog className="dialog" ref={dialog} aria-labelledby="save-title">
      <div className="dialog-body">
        <h2 id="save-title">{saveAs.title}</h2>
        <div className="formats">
          {FORMATS.map((format) => (
            <button
              key={format}
              type="button"
              className="format"
              disabled={state === 'busy'}
              onClick={() => void pick(format)}
            >
              <strong>{saveAs[format].name}</strong>
              <span>{saveAs[format].about}</span>
            </button>
          ))}
        </div>
        <p className={state === 'failed' ? 'help-error' : 'quiet'} role="status" hidden={state === 'ready'}>
          {state === 'failed' ? saveAs.failed : saveAs.busy}
        </p>
        <div className="actions">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            {saveAs.cancel}
          </button>
        </div>
      </div>
    </dialog>
  );
  return { ask, dialog: element };
}
