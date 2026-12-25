import React, { createContext, useContext, useState, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { isSignInNeeded, setSessionActive, subscribeToSession } from '../services/session';
import { fetchUser, signOut, type User } from '../services/signIn';

interface AuthContextType {
  token: string | null;
  user: User | null;
  login: (token: string, userData?: User) => void;
  logout: () => void;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** The server no longer accepts the sign-in; the page stays open until the user signs in again. */
  signInNeeded: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const signInNeeded = useSyncExternalStore(subscribeToSession, isSignInNeeded);

  const clearSession = () => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    setSessionActive(false);
  };

  // Only the token kept from an earlier visit needs checking; login() brings a fresh one.
  useEffect(() => {
    const checkStoredToken = async () => {
      const stored = localStorage.getItem('token');
      if (stored) {
        try {
          // Verify token by fetching user profile via dashboard stats
          setUser(await fetchUser(stored));
          setSessionActive(true);
        } catch (error) {
          console.error("Token invalid or expired", error);
          clearSession();
        }
      }
      setIsLoading(false);
    };
    checkStoredToken();
  }, []);

  const login = (newToken: string, userData?: User) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
    if (userData) {
      setUser(userData);
    }
    setSessionActive(true);
  };

  const logout = () => {
    const activeToken = localStorage.getItem('token');
    if (activeToken) {
      signOut(activeToken).catch(() => {});
    }
    clearSession();
  };

  return (
    <AuthContext.Provider value={{
      token,
      user,
      login,
      logout,
      isAuthenticated: !!token,
      isLoading,
      signInNeeded
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const useOptionalAuth = () => useContext(AuthContext) ?? null;
