import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
} from "react";

import api from "../lib/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState("");

  // Prevent duplicate app visit records
  const visitRecordedRef = useRef(false);

  // Record app visit
  const recordAppVisit = useCallback(async () => {
    if (visitRecordedRef.current) return;

    // Set flag before API request
    visitRecordedRef.current = true;

    try {
      await api.post("/api/activity/visit");
    } catch (error) {
      visitRecordedRef.current = false;

      console.error("Unable to record app visit:", error);
    }
  }, []);

  // Handle expired, invalid, or suspended sessions
  useEffect(() => {
    const handleSessionExpired = (event) => {
      setUser(null);
      setAuthLoading(false);
      visitRecordedRef.current = false;

      setSessionExpiredMessage(
        event.detail?.message ||
          "Your session has expired or is no longer valid. Please log in again."
      );
    };

    const handleAccountSuspended = (event) => {
      setUser(null);
      setAuthLoading(false);
      visitRecordedRef.current = false;

      const reason = event.detail?.reason ? ` Reason: ${event.detail.reason}` : "";
      setSessionExpiredMessage(
        (event.detail?.message ||
          "Your account has been suspended. Please contact an administrator for assistance.") +
          reason
      );
    };

    window.addEventListener("session-expired", handleSessionExpired);
    window.addEventListener("account-suspended", handleAccountSuspended);

    return () => {
      window.removeEventListener("session-expired", handleSessionExpired);
      window.removeEventListener("account-suspended", handleAccountSuspended);
    };
  }, []);

  // Check existing login session
  const refreshUser = useCallback(async () => {
    try {
      const response = await api.get("/api/user");
      setUser(response.data.user);
      return response.data.user;
    } catch (error) {
      if (error.response?.status === 401 || error.response?.status === 419) {
        setUser(null);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    const handleAdminDenied = () => {
      refreshUser();
    };

    window.addEventListener("admin-access-denied", handleAdminDenied);
    return () => {
      window.removeEventListener("admin-access-denied", handleAdminDenied);
    };
  }, [refreshUser]);

  useEffect(() => {
    const checkUser = async () => {
      try {
        const response = await api.get("/api/user", {
          skipSessionExpiredOn401: true,
        });

        setUser(response.data.user);

        // Record app visit
        await recordAppVisit();
      } catch (error) {
        setUser(null);

        if (error.response?.status === 419) {
          setSessionExpiredMessage(
            error.response.data?.message ||
              "Your session has expired or is no longer valid. Please log in again."
          );
        } else if (
          error.response?.status === 403 &&
          error.response?.data?.code === "account_suspended"
        ) {
          const reason = error.response.data?.suspension_reason
            ? ` Reason: ${error.response.data.suspension_reason}`
            : "";
          setSessionExpiredMessage(
            (error.response.data?.message ||
              "Your account has been suspended. Please contact an administrator for assistance.") +
              reason
          );
        } else if (error.response?.status !== 401) {
          console.error("Authentication check failed:", error);
        }
      } finally {
        setAuthLoading(false);
      }
    };

    checkUser();
  }, [recordAppVisit]);

  // Register
  const register = async (formData) => {
    await api.get("/sanctum/csrf-cookie");

    const response = await api.post("/api/register", formData);

    return response.data;
  };

  // Login
  const login = async (credentials) => {
    await api.get("/sanctum/csrf-cookie");

    const response = await api.post("/api/login", credentials);

    setUser(response.data.user);
    setSessionExpiredMessage("");

    // Record app visit
    await recordAppVisit();

    return response.data;
  };

  // Logout
  const logout = async () => {
    try {
      await api.post("/api/logout");
    } finally {
      setUser(null);
      setSessionExpiredMessage("");

      // Allow a new visit after the next login
      visitRecordedRef.current = false;
    }
  };

  // Upload profile image
  const uploadProfileImage = async (file) => {
    const formData = new FormData();
    formData.append("profile_image", file);

    const response = await api.post("/api/profile/image", formData);

    setUser((previousUser) => ({
      ...previousUser,
      profile_image: response.data.profile_image,
      profile_image_url: response.data.profile_image_url,
    }));

    return response.data;
  };

  // Delete profile image
  const deleteProfileImage = async () => {
    const response = await api.delete("/api/profile/image");

    setUser((previousUser) => ({
      ...previousUser,
      profile_image: null,
      profile_image_url: null,
    }));

    return response.data;
  };

  // Update profile
  const updateProfile = async (formData) => {
    const response = await api.put("/api/profile", formData);

    setUser(response.data.user);

    return response.data;
  };

  // Change password
  const changePassword = async (passwordData) => {
    const response = await api.put(
      "/api/profile/password",
      passwordData
    );

    return response.data;
  };

  const isSuperAdmin = user?.role === "super_admin";
  const isAdmin = isSuperAdmin || user?.role === "admin";

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        isSuperAdmin,
        authLoading,
        sessionExpiredMessage,
        refreshUser,
        register,
        login,
        logout,
        uploadProfileImage,
        deleteProfileImage,
        updateProfile,
        changePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}