const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim()

const apiBaseUrl = import.meta.env.DEV
  ? configuredApiBaseUrl || 'http://localhost:4000'
  : ''

export const API_BASE_URL = apiBaseUrl.replace(/\/+$/, '')
