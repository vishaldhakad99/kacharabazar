import axios from 'axios';
import toast from 'react-hot-toast';

const TOKEN_KEY = 'kb_auth_token';

export const setAuthToken = (token) => {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
};

export const clearAuthToken = () => setAuthToken(null);

export const getAuthToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach Bearer token fallback alongside httpOnly cookies
api.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor to handle errors gracefully
api.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const message =
      error.response?.data?.message ||
      error.message ||
      'An unexpected network error occurred';

    if (error.response?.status === 401) {
      clearAuthToken();
    }

    // Avoid toast spam on silent/background requests (e.g. /auth/me, landing map preload)
    const isAuthMe = error.config?.url?.includes('/auth/me');
    const isSilent = Boolean(error.config?.silent);
    if (!isAuthMe && !isSilent && error.response?.status !== 401) {
      toast.error(message);
    }

    return Promise.reject(error.response?.data || { success: false, message });
  }
);

export default api;
