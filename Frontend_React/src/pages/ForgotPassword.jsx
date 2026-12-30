
import { useState } from "react";
import api from "../lib/api";
import "./Auth.css";

function ForgotPassword({ initialEmail = "", onBackToLogin }) {
    const [email, setEmail] = useState(initialEmail);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const handleSubmit = async (event) => {
        event.preventDefault();

        setLoading(true);
        setError("");
        setSuccess("");

        try {
            await api.get("/sanctum/csrf-cookie");
            const response = await api.post("/api/forgot-password", {
                email
            });

            setSuccess(response.data.message);
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to send reset link. Please try again."
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="auth-page">
            <div className="auth-card">

                <div className="auth-brand">
                    <img
                        src="/icon-192.png?v=taskflow-2"
                        alt="TaskFlow logo"
                        className="auth-logo"
                    />
                    <h2>TaskFlow</h2>
                    <p>YOUR PERSONAL PRODUCTIVITY SPACE</p>
                </div>

                <div className="auth-heading">
                    <h1>Forgot Password?</h1>
                    <p>Enter your registered email to receive a reset link.</p>
                </div>

                {error && (
                    <div className="auth-error" role="alert">
                        {error}
                    </div>
                )}

                {success && (
                    <div className="auth-success" role="status">
                        {success}
                    </div>
                )}

                <form onSubmit={handleSubmit}>
                    <label htmlFor="forgot-email">Email Address</label>

                    <input
                        id="forgot-email"
                        type="email"
                        placeholder="Enter your registered email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        autoComplete="email"
                        required
                    />

                    <button
                        type="submit"
                        className="auth-submit"
                        disabled={loading}
                    >
                        {loading ? "Sending..." : "Send Reset Link"}
                    </button>
                </form>

                <div className="auth-footer">
                    <button
                        type="button"
                        className="auth-link"
                        onClick={onBackToLogin}
                    >
                        Back to Login
                    </button>
                </div>

            </div>
        </div>
    );
}

export default ForgotPassword;
