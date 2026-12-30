
import axios from "axios";

const api = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL,
    withCredentials: true,
    withXSRFToken: true,
    headers: {
        Accept: "application/json"
    }
});

api.interceptors.response.use(
    (response) => response,
    (error) => {
        const requestUrl = String(error.config?.url || "");
        const isPublicAuthRequest =
            requestUrl.includes("/api/login") ||
            requestUrl.includes("/api/register") ||
            requestUrl.includes("/api/forgot-password") ||
            requestUrl.includes("/api/reset-password");

        if (
            error.response?.status === 419 ||
            (error.response?.status === 401 &&
                !isPublicAuthRequest &&
                !error.config?.skipSessionExpiredOn401)
        ) {
            window.dispatchEvent(
                new CustomEvent("session-expired", {
                    detail: {
                        message: error.response.data?.message ||
                            "Your session has expired. Please log in again."
                    }
                })
            );
        } else if (
            error.response?.status === 403 &&
            error.response?.data?.code === "account_suspended"
        ) {
            window.dispatchEvent(
                new CustomEvent("account-suspended", {
                    detail: {
                        message: error.response.data?.message ||
                            "Your account has been suspended. Please contact an administrator for assistance.",
                        reason: error.response.data?.suspension_reason || ""
                    }
                })
            );
        } else if (
            error.response?.status === 403 &&
            typeof error.config?.url === "string" &&
            error.config.url.includes("/api/admin")
        ) {
            window.dispatchEvent(
                new CustomEvent("admin-access-denied", {
                    detail: {
                        message: error.response.data?.message ||
                            "Administrative access is no longer available for your account."
                    }
                })
            );
        }

        return Promise.reject(error);
    }
);

export default api;
