import { useEffect, useState } from 'react'
import Planner from './Planner'
import Start from './Start'

const eventFromHash = () => location.hash.match(/^#\/e\/([\w-]+)/)?.[1] ?? null

export default function App() {
  const [eventId, setEventId] = useState(eventFromHash)
  useEffect(() => {
    const onHash = () => setEventId(eventFromHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const open = (id: string | null) => { location.hash = id ? `/e/${id}` : '' }
  return eventId ? <Planner key={eventId} eventId={eventId} onExit={() => open(null)} /> : <Start onOpen={open} />
}
