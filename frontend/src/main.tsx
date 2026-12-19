import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
)

// Ambient loops (lights, snow, garland) pause while the tab is hidden
const syncHidden = () => document.documentElement.classList.toggle('tab-hidden', document.hidden)
document.addEventListener('visibilitychange', syncHidden)
syncHidden()
