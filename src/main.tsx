import React from "react"
import ReactDOM from "react-dom/client"
import { BrowserRouter } from "react-router-dom"
import App from "./App"
import { ToastProvider } from "@/components/sheild/toast"
import { LanguageProvider } from "./i18n/LanguageProvider"
import "./globals.css"

// LanguageProvider is outermost so every screen — including the toasts and any
// error boundary — reads the same active language. It sets <html lang> from
// stored preference before the first paint, so the app opens in the language
// the user last chose with no flash of English.
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <LanguageProvider>
      <BrowserRouter>
        <ToastProvider>
          <App />
        </ToastProvider>
      </BrowserRouter>
    </LanguageProvider>
  </React.StrictMode>,
)
