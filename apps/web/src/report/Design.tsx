/** The design grade, explained by the four aspects people judge a site's looks by (ADR-0043). */
import type { Report } from '@agentic-site-validator/engine';
import { aheadOfPopular, onCurrentScales, POPULAR_SITES } from '@agentic-site-validator/engine/rubric';
import { Cost, pointsShown } from '../components/pen.tsx';
import { Entry, Fold, Part } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { LANG_TAG } from '../i18n/language.ts';
import { midSentence } from '../lib/format.ts';
import { anchorOf, type DesignGrade, type DesignPoint, type FacetView } from '../lib/report.ts';
import { PointExplained, useWords } from './Explained.tsx';

function Improve({ point }: { point: DesignPoint }) {
  const { format } = useCopy();
  const wordsOf = useWords();
  return (
    <li>
      <Fold
        id={anchorOf(point.checkId)}
        summary={
          <span>
            {wordsOf(point.checkId).problem}{' '}
            {point.points > 0 && (
              <span className="ink-red">{`−${format.number(pointsShown(point.points), 1)}`}</span>
            )}
          </span>
        }
      >
        <PointExplained point={point} />
      </Fold>
    </li>
  );
}

function FacetEntry({ view, review }: { view: FacetView; review: DesignGrade['review'] }) {
  const { ui, format, check } = useCopy();
  const { designPart } = ui.report;
  const { name, means } = ui.facets[view.facet];
  const comment = review?.facets.find((f) => f.facet === view.facet)?.comment;
  const good = view.good.map(({ checkId }) => midSentence(check(checkId)?.name ?? checkId));
  return (
    <Entry
      margin={
        view.points > 0 ? (
          <Cost points={view.points} />
        ) : (
          <strong className="ink-good">{designPart.kept}</strong>
        )
      }
    >
      <h3>{name}</h3>
      <p>{means}</p>
      {view.reviewed !== undefined && comment && (
        <blockquote lang={LANG_TAG[review.language]}>
          <p>{comment}</p>
          <footer className="small">{designPart.reviewed(format.number(view.reviewed))}</footer>
        </blockquote>
      )}
      {view.improve.length > 0 && (
        <ul>
          {view.improve.map((point) => (
            <Improve key={point.checkId} point={point} />
          ))}
        </ul>
      )}
      {good.length > 0 && <p className="quiet">{designPart.good(format.list(good))}</p>}
      {view.points > 0 && view.improve.length === 0 && <p className="quiet">{designPart.small}</p>}
    </Entry>
  );
}

/** Claude's opinion as a designer, only when a run asked for it. */
function Review({ review }: { review: NonNullable<DesignGrade['review']> }) {
  const { designPart } = useCopy().ui.report;
  return (
    <div className="review" lang={LANG_TAG[review.language]}>
      <h3>{designPart.review}</h3>
      <p className="lead">{review.impression}</p>
      {review.strengths.length > 0 && (
        <>
          <h4>{designPart.strengths}</h4>
          <ul className="bullets">
            {review.strengths.map((strength) => (
              <li key={strength}>{strength}</li>
            ))}
          </ul>
        </>
      )}
      {review.problems.length > 0 && (
        <>
          <h4>{designPart.improve}</h4>
          <ul className="review-problems">
            {review.problems.map(({ title, where, why, suggestion }) => (
              <li key={title}>
                <h5>{title}</h5>
                <p>
                  {why} {suggestion}
                </p>
                <p className="small quiet">
                  {designPart.where}: {where}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="small quiet">{designPart.reviewNote(review.model)}</p>
    </div>
  );
}

export function Design({ report, facets }: { report: Report; facets: readonly FacetView[] }) {
  const { designPart } = useCopy().ui.report;
  const { verdict } = report;
  // A report made before the design had a grade has nothing to show here.
  if (!verdict || verdict.regraded) return null;
  const { design } = verdict;
  return (
    <Part id="design" title={designPart.title} lead={designPart.lead} className="part-desk">
      {design.review && <Review review={design.review} />}
      {design.measured !== null && onCurrentScales(report) && (
        <p className="lead">{designPart.compared(aheadOfPopular(design.measured), POPULAR_SITES.count)}</p>
      )}
      {design.reviewNote && <p className="note">{designPart.noReview}</p>}
      {design.measured === null ? (
        <p>{designPart.noScore}</p>
      ) : (
        <div className="entries">
          {facets.map((view) => (
            <FacetEntry key={view.facet} view={view} review={design.review} />
          ))}
        </div>
      )}
    </Part>
  );
}
