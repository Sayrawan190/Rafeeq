import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/aref-ruqaa/arabic-400.css'
import '@fontsource/aref-ruqaa/arabic-700.css'
import '@fontsource/aref-ruqaa/latin-400.css'
import '@fontsource/aref-ruqaa/latin-700.css'
import '@fontsource/amiri/arabic-400.css'
import '@fontsource/amiri/arabic-700.css'
import '@fontsource/amiri/latin-400.css'
import '@fontsource/amiri-quran/arabic-400.css'
import '@fontsource/noto-naskh-arabic/arabic-400.css'
import '@fontsource/noto-naskh-arabic/arabic-700.css'
import '@fontsource/noto-naskh-arabic/latin-400.css'
import '@fontsource/noto-naskh-arabic/latin-700.css'
import '@fontsource/noto-sans-arabic/arabic-400.css'
import './styles.css'
import { App } from './app'
import { Guard } from './report'

// Loaded only when asked for, so users do not download it.
const Admin = lazy(() => import('./admin'))
const admin = /^\/admin(\/|$)/.test(location.pathname)

createRoot(document.getElementById('root')!).render(<Guard>{admin ? <Suspense fallback={null}><Admin /></Suspense> : <App />}</Guard>)
