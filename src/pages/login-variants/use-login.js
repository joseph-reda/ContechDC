import { useState } from "react";
import { API_URL } from "../../config";
import { withBase } from "../../utils/basePath";
import { setStored, storeUser } from "../../utils/storage";

const HOME_BY_ROLE = {
  admin: "/admin",
  dc: "/dc",
  engineer: "/engineer",
  head: "/engineer",
};

/**
 * Shared sign-in behaviour for every login direction.
 * Keeps the real API contract so each variant is a genuine, working screen
 * rather than a mock. A full navigation is used on success so the session
 * cookie and stored user are picked up by the rest of the application.
 */
export function useLogin() {
  const [form, setForm] = useState({ username: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const update = (field) => (event) => {
    const value = event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
    if (error) setError("");
  };

  const submit = async (event, credentials) => {
    event?.preventDefault?.();
    const username = (credentials?.username ?? form.username).trim();
    const password = credentials?.password ?? form.password;

    if (!username || !password) {
      setError("Enter your username and password to continue.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_URL}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username, password }),
      });
      const raw = await response.text();
      let data = {};

      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        throw new Error("The local server returned an unreadable response. Try again.");
      }

      if (!response.ok) {
        throw new Error(
          response.status === 401
            ? "That username and password do not match an account."
            : data.error || "Sign-in failed. Check the local server and try again."
        );
      }

      if (!data.user) throw new Error("The server did not return your account. Try again.");

      storeUser(data.user);
      setStored("last_activity", Date.now().toString());
      window.location.assign(withBase(HOME_BY_ROLE[data.user.role] || "/engineer"));
    } catch (requestError) {
      setError(requestError.message || "Unable to reach the local server. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return {
    form,
    error,
    loading,
    revealed,
    update,
    submit,
    // Public demo only: fills the form with a demo account and signs in.
    signInAs: (username, password) => {
      setForm({ username, password });
      return submit(null, { username, password });
    },
    toggleReveal: () => setRevealed((value) => !value),
  };
}
