import { touchPresence } from '../firebase/socialService';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { User as FirebaseUser, onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, testConnection } from '../firebase/config';
import { UserProfile } from '../types/bizmunity';
import { calculateStreakBonus } from '../utils/bizmunityLogic';
import { updateUserProfile } from '../firebase/authService';

interface AuthContextType {
  currentUser: FirebaseUser | null;
  userProfile: UserProfile | null;
  loading: boolean;
  authReady: boolean;
  isNewGoogleUser: boolean;
  /** v3.1: true once the signed-in user's users/{uid} doc has been read at least once (exists or not). */
  profileLoaded: boolean;
  pendingGoogleUser: FirebaseUser | null;
  setPendingGoogleUser: (user: FirebaseUser | null) => void;
  setIsNewGoogleUser: (isNew: boolean) => void;
  refreshProfile: () => void;
}

const AuthContext = createContext<AuthContextType>({
  currentUser: null,
  userProfile: null,
  loading: true,
  authReady: false,
  isNewGoogleUser: false,
  profileLoaded: false,
  pendingGoogleUser: null,
  setPendingGoogleUser: () => {},
  setIsNewGoogleUser: () => {},
  refreshProfile: () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isNewGoogleUser, setIsNewGoogleUser] = useState<boolean>(false);
  const [profileLoaded, setProfileLoaded] = useState<boolean>(false);
  const [pendingGoogleUser, setPendingGoogleUser] = useState<FirebaseUser | null>(null);

  // Validate live Firestore connection on initial boot
  useEffect(() => {
    testConnection();
  }, []);

  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      // v3.1: drop the previous account's listener and wait for this account's profile.
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }
      setProfileLoaded(false);
      setCurrentUser(user);
      setLoading(false);
      setAuthReady(true);

      if (user) {
        // Listen to live user profile from Firestore
        const userRef = doc(db, 'users', user.uid);
        unsubscribeProfile = onSnapshot(
          userRef,
          (docSnap) => {
            if (docSnap.exists()) {
              const profile = { id: docSnap.id, ...docSnap.data() } as UserProfile;
              setUserProfile(profile);

              // v3: points and streaks are server-computed per community (QR check-ins), so the
              // old app-side daily login bonus no longer writes points. Only presence is updated here.
              touchPresence();
            } else {
              setUserProfile(null);
            }
            setProfileLoaded(true);
          },
          (error) => {
            console.error('Error listening to user profile:', error);
            setProfileLoaded(true);
          }
        );
      } else {
        setUserProfile(null);
        setProfileLoaded(true);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfile) unsubscribeProfile();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        userProfile,
        loading,
        authReady,
        isNewGoogleUser,
        profileLoaded,
        pendingGoogleUser,
        setPendingGoogleUser,
        setIsNewGoogleUser,
        refreshProfile: () => {},
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
