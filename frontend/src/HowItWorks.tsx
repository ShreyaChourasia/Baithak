import { useEffect, useRef, useState } from 'react'
import { api, type Run, type WeddingEvent } from './api'

/** What actually runs, with each workflow step lit as it runs and its real timing.
 *  It never claims AWS while the app runs on a laptop: the runtime comes from the API itself. */
export default function HowItWorks({ ev, run, open, onClose }: { ev: WeddingEvent; run: Run | null; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [rt, setRt] = useState<{ where: 'local' | 'aws'; bedrock: boolean } | null>(null)
  useEffect(() => {
    if (open) { ref.current?.showModal(); api.runtime().then(setRt).catch(() => setRt(null)) } else ref.current?.close()
  }, [open])
  const aws = rt?.where === 'aws'
  const at = run ? ev.steps.findIndex(s => s.id === run.step) : -1
  const state = (i: number, id: string) =>
    run?.status === 'running' ? (i < at ? 'done' : i === at ? 'now' : 'todo') : run?.timings?.[id] !== undefined ? 'done' : 'todo'
  const ms = (id: string) => { const t = run?.timings?.[id]; return t === undefined ? '' : t >= 1000 ? `${(t / 1000).toFixed(1)} s` : `${t} ms` }
  const where: Record<string, string> = aws
    ? { validate: 'Lambda', read_rules: 'Lambda', solve: 'Lambda · OR-Tools', explain: 'Lambda', save: 'S3 + DynamoDB' }
    : { validate: 'this laptop', read_rules: 'this laptop', solve: 'OR-Tools solver, this laptop', explain: 'this laptop', save: 'this laptop' }
  return (
    <dialog ref={ref} className="how" onClose={onClose} aria-labelledby="how-title">
      <div className="how-head">
        <h2 id="how-title">How it works</h2>
        <button className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      {!aws && <p className="notice how-note">Running on this laptop. On AWS the same five steps run as a Step Functions workflow; this copy isn't deployed yet, so no AWS timings are shown.</p>}
      <ol className="how-flow" aria-label="Plan workflow">
        <li className="how-box how-edge">{aws ? 'This app · Amplify' : 'This app · localhost'}</li>
        <li className="how-box how-edge">{aws ? 'API Gateway' : 'Local API'}</li>
        <li className="how-sf">
          <p className="how-sf-title">{aws ? 'Step Functions · “Plan”' : 'The “Plan” workflow'}</p>
          <ol>
            {ev.steps.map((s, i) => (
              <li key={s.id} className={`how-box how-${state(i, s.id)}`}>
                <strong>{s.label}</strong>
                <span className="small">{where[s.id]}</span>
                <span className="how-ms">{ms(s.id)}</span>
              </li>
            ))}
          </ol>
          <p className="small">{rt?.bedrock ? 'Typed rules are read by Amazon Bedrock (Nova 2 Lite) when you add them.' : 'Typed rules are read by the basic parser: Amazon Bedrock is offline.'}</p>
        </li>
      </ol>
      <p className="small muted">{run ? 'Timings are from your latest plan.' : 'Plan seating to see each step light up with its real timing.'}</p>
    </dialog>
  )
}
