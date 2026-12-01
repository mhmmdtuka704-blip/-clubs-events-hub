import { useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { safeReturnTo } from '../lib/navigation.js';
import FormField, { focusInvalid } from '../components/FormField.jsx';
import Icon from '../components/Icon.jsx';

// Quick checks that save a round trip. The API repeats and extends every rule (lengths, email
// format, password strength, bcrypt's 72-byte limit) and its messages are shown the same way.
function checkBeforeSending(values, register) {
  const fields = {};
  if (register && !values.name.trim()) fields.name = 'Enter your name.';
  if (!values.email.trim()) fields.email = 'Enter your email address.';
  if (!values.password) fields.password = register ? 'Create a password.' : 'Enter your password.';
  if (register) {
    if (!values.confirmPassword) fields.confirmPassword = 'Confirm your password.';
    else if (values.confirmPassword !== values.password)
      fields.confirmPassword = 'The passwords do not match.';
  }
  return fields;
}

function AuthForm({ register }) {
  const { notify } = useApp();
  const auth = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const formRef = useRef(null);
  const [values, setValues] = useState({ name: '', email: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [visiblePassword, setVisiblePassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const returnTo = safeReturnTo(params.get('returnTo'));
  const switchUrl = `/${register ? 'login' : 'register'}?returnTo=${encodeURIComponent(returnTo)}`;
  if (auth.isAuthenticated) return <Navigate to={returnTo} replace />;
  const field = (name) => ({
    value: values[name],
    onChange: (event) => {
      setValues((previous) => ({ ...previous, [name]: event.target.value }));
      setErrors((previous) => ({ ...previous, [name]: undefined }));
      setError('');
    },
    error: errors[name],
  });
  async function submit(event) {
    event.preventDefault();
    // A second Enter press or click while the request is running must not send it again.
    if (submitting) return;
    const fields = checkBeforeSending(values, register);
    if (Object.keys(fields).length) {
      setErrors(fields);
      setError('Please check the highlighted fields.');
      focusInvalid(formRef.current);
      return;
    }
    setSubmitting(true);
    setError('');
    const result = await (register ? auth.register(values) : auth.login(values));
    if (!result.ok) {
      setSubmitting(false);
      setErrors(result.fields || {});
      setError(result.error);
      if (result.fields) focusInvalid(formRef.current);
      // Errors about the whole form (wrong password, server unreachable) return focus to the
      // password so the user can retype and press Enter again.
      else requestAnimationFrame(() => formRef.current?.querySelector('#password')?.focus());
      return;
    }
    notify(
      register
        ? 'Your account is ready. Welcome to campus!'
        : `Welcome back, ${result.user.name.split(' ')[0]}.`,
    );
    navigate(returnTo, { replace: true });
  }
  // A stored login is being checked with the API. Showing the form now could send a signed-in
  // user to the wrong place a moment later.
  if (auth.isLoading)
    return (
      <div className="campus-container py-[60px]" role="status" aria-live="polite">
        <p className="text-[var(--muted)]">Checking your session…</p>
      </div>
    );
  return (
    <div className="campus-container grid items-start gap-10 pt-[30px] pb-[45px] md:pt-[60px] md:pb-[75px] lg:grid-cols-2">
      <section className="auth-story md:pt-6 md:pr-5">
        <p className="eyebrow">MORE THAN A CAMPUS CALENDAR</p>
        <h1 className="text-[36px] md:text-[clamp(36px,4vw,52px)]">
          {register ? (
            <>
              Find your people.
              <br />
              Make it <span className="serif-word">your campus.</span>
            </>
          ) : (
            <>
              Your next plan
              <br />
              starts <span className="serif-word">right here.</span>
            </>
          )}
        </h1>
        <p>
          Discover a new interest, join a conversation and make room for experiences beyond the
          classroom.
        </p>
        <div className="auth-story-art hidden md:block" aria-hidden="true">
          <span className="story-orbit orbit-one" />
          <span className="story-orbit orbit-two" />
          <span className="story-orbit orbit-three" />
          <span className="story-center">c.</span>
          <span className="story-label">A COMMUNITY TO COME BACK TO</span>
        </div>
        <Link className="text-link mt-[18px] md:mt-0" to="/events">
          Explore events first <Icon name="arrow" size={17} />
        </Link>
      </section>
      <section className="auth-card px-5 py-[25px] md:p-[35px]" aria-labelledby="auth-title">
        <p className="eyebrow">{register ? 'JOIN THE COMMUNITY' : 'WELCOME BACK'}</p>
        <h2 id="auth-title" className="text-[26px] md:text-[28px]">
          {register ? 'Create your account' : 'Log in to your campus'}
        </h2>
        <p className="auth-subtitle">
          {register
            ? 'A few details, and you’re ready to explore.'
            : 'Your events, your clubs and your next connection.'}
        </p>
        <form ref={formRef} onSubmit={submit} noValidate aria-busy={submitting}>
          {!error && !register && auth.reason === 'expired' && (
            <div className="form-alert" role="status">
              Your session has ended. Log in again to continue.
            </div>
          )}
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          {register && (
            <FormField
              name="name"
              label="Your name"
              autoComplete="name"
              required
              maxLength={60}
              placeholder="Alex Morgan"
              {...field('name')}
            />
          )}
          <FormField
            name="email"
            label="Email address"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            placeholder="you@example.com"
            {...field('email')}
          />
          <div className="password-field">
            <FormField
              name="password"
              label="Password"
              type={visiblePassword ? 'text' : 'password'}
              autoComplete={register ? 'new-password' : 'current-password'}
              required
              maxLength={128}
              hint={
                register ? 'At least 8 characters, including a letter and a number.' : undefined
              }
              {...field('password')}
            />
            <button
              type="button"
              className="password-toggle"
              aria-label={`${visiblePassword ? 'Hide' : 'Show'} ${register ? 'passwords' : 'password'}`}
              aria-pressed={visiblePassword}
              onClick={() => setVisiblePassword((value) => !value)}
            >
              {visiblePassword ? 'Hide' : 'Show'}
            </button>
          </div>
          {register && (
            <FormField
              name="confirmPassword"
              label="Confirm password"
              type={visiblePassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              maxLength={128}
              {...field('confirmPassword')}
            />
          )}
          <button
            className="button w-full auth-submit aria-disabled:cursor-progress aria-disabled:opacity-70"
            type="submit"
            // Not `disabled`: that would drop keyboard focus from the button mid-request.
            aria-disabled={submitting}
          >
            {submitting
              ? register
                ? 'Creating account…'
                : 'Logging in…'
              : register
                ? 'Create account'
                : 'Log in'}
            {!submitting && <Icon name="arrow" size={17} />}
          </button>
        </form>
        <p className="auth-switch">
          {register ? 'Already part of the community?' : 'New around here?'}{' '}
          <Link to={switchUrl}>{register ? 'Log in' : 'Create an account'}</Link>
        </p>
      </section>
    </div>
  );
}

export function Login() {
  return <AuthForm key="login" register={false} />;
}
export function Register() {
  return <AuthForm key="register" register />;
}
