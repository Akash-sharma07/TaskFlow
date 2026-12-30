
import { useState } from "react";
import api from "../lib/api";
import "./Auth.css";

function ResetPassword({ onBackToLogin }) {
  const params = new URLSearchParams(window.location.search);

  const token = params.get("token") || "";
  const email = params.get("email") || "";

  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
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
      const response = await api.post("/api/reset-password", {
        token,
        email,
        password,
        password_confirmation: passwordConfirmation,
      });

      setSuccess(response.data.message);
      setPassword("");
      setPasswordConfirmation("");
    } catch (err) {
      const validationErrors = err.response?.data?.errors;

      setError(
        (validationErrors &&
          Object.values(validationErrors).flat()[0]) ||
          err.response?.data?.message ||
          "Unable to reset password. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  if (!token || !email) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h2>Invalid Reset Link</h2>
          <p>This password reset link is invalid or incomplete.</p>
          <button
            type="button"
            className="primary-button"
            onClick={onBackToLogin}
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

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

        <h2>Reset Password</h2>
        <p>Create a new password for your account.</p>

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

        {!success && (
          <form onSubmit={handleSubmit}>
            <label htmlFor="new-password">New Password</label>
            <input
              id="new-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter new password"
              minLength={8}
              required
            />

            <label htmlFor="confirm-password">
              Confirm New Password
            </label>
            <input
              id="confirm-password"
              type="password"
              value={passwordConfirmation}
              onChange={(e) =>
                setPasswordConfirmation(e.target.value)
              }
              placeholder="Confirm new password"
              minLength={8}
              required
            />

            <button
              type="submit"
              className="primary-button"
              disabled={loading}
            >
              {loading ? "Resetting..." : "Reset Password"}
            </button>
          </form>
        )}

        {success && (
          <button
            type="button"
            className="primary-button"
            onClick={onBackToLogin}
          >
            Back to Login
          </button>
        )}
      </div>
    </div>
  );
}

export default ResetPassword;
