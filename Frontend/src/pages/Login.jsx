
import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import "./Auth.css";

function Login({
    onSwitchToRegister,
    onSwitchToForgotPassword,
    sessionExpiredMessage = "",
}) {
    const { login } = useAuth();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const [lockoutSeconds, setLockoutSeconds] = useState(0);
    const [hasLockout, setHasLockout] = useState(false);

    // Countdown timer
    useEffect(() => {
        if (lockoutSeconds <= 0) return;

        const timer = setTimeout(() => {
            setLockoutSeconds((previous) => previous - 1);
        }, 1000);

        return () => clearTimeout(timer);
    }, [lockoutSeconds]);

    // Format countdown as MM:SS
    const formatCountdown = (seconds) => {
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = seconds % 60;

        return `${String(minutes).padStart(2, "0")}:${String(
            remainingSeconds
        ).padStart(2, "0")}`;
    };

    // Login form submission
    const handleSubmit = async (event) => {
        event.preventDefault();

        if (lockoutSeconds > 0) return;

        setLoading(true);
        setError("");
        setHasLockout(false);

        try {
            await login({
                email,
                password,
            });

            setEmail("");
            setPassword("");
            setLockoutSeconds(0);
            setHasLockout(false);

        } catch (err) {
            const status = err.response?.status;
            const responseData = err.response?.data;

            if (status === 429) {
                const retryAfter = Number(
                    responseData?.retry_after ||
                    err.response?.headers?.["retry-after"] ||
                    60
                );

                setLockoutSeconds(
                    Number.isFinite(retryAfter)
                        ? Math.max(1, retryAfter)
                        : 60
                );

                setHasLockout(true);

                setError(
                    responseData?.message ||
                    "Too many login attempts. Please try again later."
                );
            } else {
                const validationErrors = responseData?.errors;

                setError(
                    (validationErrors &&
                        Object.values(validationErrors).flat()[0]) ||
                    (status === 403 && responseData?.code === "account_suspended" && responseData?.suspension_reason
                        ? `${responseData.message} Reason: ${responseData.suspension_reason}`
                        : responseData?.message) ||
                    "Invalid email or password. Please try again."
                );
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="auth-page">
            <div className="auth-card">

                <div className="auth-brand login-brand">
                    <img
                        src="/icon-192.png?v=taskflow-2"
                        alt="TaskFlow logo"
                        className="login-brand-icon"
                    />
                    <span className="login-brand-name">TaskFlow</span>
                </div>

                <h2 className="login-heading">Welcome Back</h2>
                <p className="login-subtitle">Sign in to pick up where you left off.</p>

                {sessionExpiredMessage && (
                    <div className="auth-error" role="alert">
                        {sessionExpiredMessage}
                    </div>
                )}

                {error && (
                    <div className="auth-error" role="alert">
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit}>
                    <label htmlFor="login-email">
                        Email Address
                    </label>

                    <input
                        id="login-email"
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="Enter your email"
                        autoComplete="email"
                        required
                    />

                    <label htmlFor="login-password">
                        Password
                    </label>

                    <input
                        id="login-password"
                        type="password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder="Enter your password"
                        autoComplete="current-password"
                        required
                    />

                    <div className="forgot-password-row">
                        <button
                            type="button"
                            className="text-button"
                            onClick={() =>
                                onSwitchToForgotPassword?.(email)
                            }
                        >
                            Forgot Password?
                        </button>
                    </div>

                    <button
                        type="submit"
                        className="primary-button"
                        disabled={loading || lockoutSeconds > 0}
                    >
                        {loading
                            ? "Logging in..."
                            : lockoutSeconds > 0
                            ? "Please Wait..."
                            : "Login"}
                    </button>

                    {lockoutSeconds > 0 && (
                        <p className="login-lockout-timer">
                            You can try again in{" "}
                            {formatCountdown(lockoutSeconds)}
                        </p>
                    )}

                    {hasLockout && lockoutSeconds === 0 && (
                        <p className="login-lockout-timer">
                            You can try logging in now.
                        </p>
                    )}
                </form>

                <div className="auth-switch">
                    Don't have an account?{" "}
                    <button
                        type="button"
                        className="text-button"
                        onClick={onSwitchToRegister}
                    >
                        Create Account
                    </button>
                </div>

            </div>
        </div>
    );
}

export default Login;
