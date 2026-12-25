import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { isSessionActive, isSignInNeeded, waitForSignIn } from './session';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Signing in and out: brings its own credentials and never waits for a new sign-in. */
    ownAuth?: boolean;
    /** Set on a request that was sent again after a new sign-in. */
    resent?: boolean;
  }
}

const getBaseUrl = () => {
  return import.meta.env.VITE_API_URL || '';
};

const api = axios.create({
  baseURL: getBaseUrl(),
  headers: {
    'Content-Type': 'application/json',
  },
});

/** GETs waiting for a new sign-in. One of each is enough: pages poll every few seconds. */
const heldGets = new Set<string>();

async function holdUntilSignIn(config: InternalAxiosRequestConfig): Promise<boolean> {
  const key = config.method === 'get' ? api.getUri(config) : null;
  if (key && heldGets.has(key)) return false;
  if (key) heldGets.add(key);
  try {
    return await waitForSignIn();
  } finally {
    if (key) heldGets.delete(key);
  }
}

api.interceptors.request.use(async (config) => {
  if (config.ownAuth) return config;
  if (isSignInNeeded() && !(await holdUntilSignIn(config))) {
    throw new axios.CanceledError('Not signed in', undefined, config);
  }
  const token = localStorage.getItem('token');
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const { config } = error;
  // The server checks the sign-in before it does anything, so a refused request can be repeated.
  if (error.response?.status !== 401 || !config || config.ownAuth || config.resent || !isSessionActive()) {
    throw error;
  }
  const token = localStorage.getItem('token');
  const renewedMeanwhile = !!token && config.headers['Authorization'] !== `Bearer ${token}`;
  if (!renewedMeanwhile && !(await holdUntilSignIn(config))) throw error;
  return api.request({ ...config, resent: true });
});

export default api;
