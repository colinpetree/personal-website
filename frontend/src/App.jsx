import { Outlet } from 'react-router'
import Navbar from './components/Navbar'
import { ToastProvider } from './context/ToastContext'

export default function App() {
  return (
    <ToastProvider>
      {/* Marks a public page so index.css's large-screen scaling applies
          (html:has([data-site-scale])); admin routes don't render App. */}
      <div data-site-scale hidden />
      <Navbar />
      <Outlet />
    </ToastProvider>
  )
}
