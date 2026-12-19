import { useEffect, useState } from 'react'
import Finder from './Finder'
import Planner from './Planner'
import Start from './Start'

const eventFromHash = () => location.hash.match(/^#\/e\/([\w-]+)/)?.[1] ?? null
const tokenFromHash = () => location.hash.match(/^#\/find\/([\w-]+)/)?.[1] ?? null

export default function App() {
  const [eventId, setEventId] = useState(eventFromHash)
  const [token, setToken] = useState(tokenFromHash)
  useEffect(() => {
    const onHash = () => { setEventId(eventFromHash()); setToken(tokenFromHash()) }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const open = (id: string | null, play = false) => { location.hash = id ? `/e/${id}${play ? '/play' : ''}` : '' }
  if (token) return <Finder token={token} />
  return eventId ? <Planner key={eventId} eventId={eventId} play={location.hash.endsWith('/play')} onExit={() => open(null)} /> : <Start onOpen={open} />
}
