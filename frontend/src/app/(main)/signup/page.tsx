"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { sanitizeNextPath, signUpWithPassword } from "@/lib/auth";

function validatePassword(pw: string): string | null {
  if (pw.length < 6) return "Password must be at least 6 characters long.";
  if (!/[A-Z]/.test(pw)) return "Password must include at least one uppercase letter.";
  if (!/[a-z]/.test(pw)) return "Password must include at least one lowercase letter.";
  if (!/[0-9]/.test(pw)) return "Password must include at least one number.";
  if (!/[^A-Za-z0-9]/.test(pw)) return "Password must include at least one special character.";
  return null;
}

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Please enter your name.");
      return;
    }

    const pwError = validatePassword(password);
    if (pwError) {
      setError(pwError);
      return;
    }

    setSubmitting(true);
    try {
      await signUpWithPassword(trimmedName, email, password);
      const target =
        nextPath !== "/"
          ? `/login?signup=1&next=${encodeURIComponent(nextPath)}`
          : "/login?signup=1";
      router.replace(target);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to create account."
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <div className="rounded-2xl border border-border-default bg-surface-card p-6 shadow-xs sm:p-8">
        <h1 className="text-xl font-bold text-text-primary">
          Create your LINKUP account
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Sign up to start meetings, schedule calls, and collaborate.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="signup-name"
              className="block text-xs font-semibold text-text-primary"
            >
              Name
            </label>
            <input
              id="signup-name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your full name"
              className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2.5 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="signup-email"
              className="block text-xs font-semibold text-text-primary"
            >
              Email
            </label>
            <input
              id="signup-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2.5 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="signup-password"
              className="block text-xs font-semibold text-text-primary"
            >
              Password
            </label>
            <input
              id="signup-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 6 chars, upper, lower, number & symbol"
              className="mt-1 w-full rounded-xl border border-border-default bg-surface-page px-3.5 py-2.5 text-sm text-text-primary focus:border-brand-blue focus:outline-none"
            />
            <p className="mt-1.5 text-[11px] text-text-secondary">
              Must be 6+ characters and include uppercase, lowercase, a number, and a special character.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-hover disabled:opacity-60"
          >
            {submitting ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-text-secondary">
          Already have an account?{" "}
          <Link
            href={
              nextPath !== "/"
                ? `/login?next=${encodeURIComponent(nextPath)}`
                : "/login"
            }
            className="font-semibold text-brand-blue hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md px-4 py-12 text-center text-sm text-text-secondary">
          Loading sign up...
        </div>
      }
    >
      <SignupForm />
    </Suspense>
  );
}
