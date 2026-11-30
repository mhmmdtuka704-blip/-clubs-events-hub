import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import FormField, { focusInvalid } from './FormField.jsx';
import Icon from './Icon.jsx';

/**
 * Account details with edit and delete controls, for the signed-in user.
 *
 * Mount it anywhere inside `AuthProvider`; it renders nothing while signed out, and it needs
 * no props. It talks to PATCH and DELETE /api/users/me through `useAuth()`, so the page that
 * mounts it does not handle the session itself.
 *
 * @param {object} props
 * @param {string} [props.className]  Extra classes for the outer `<section>`.
 * @param {() => void} [props.onDeleted]  Called after the account is deleted, instead of
 *   navigating home. By then the session is already cleared.
 */
export default function AccountPanel({ className = '', onDeleted }) {
  const { user, updateProfile } = useAuth();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saved, setSaved] = useState(false);
  const headingId = useId();
  const editButton = useRef(null);
  if (!user) return null;

  function finishEditing(wasSaved) {
    setEditing(false);
    setSaved(wasSaved);
    // The edit button comes back after the form closes; keyboard focus returns to it.
    requestAnimationFrame(() => editButton.current?.focus());
  }

  return (
    <section
      className={`account-panel rounded-[14px] border border-(--line) bg-(--paper) p-5 md:p-[30px] ${className}`}
      aria-labelledby={headingId}
    >
      <p className="eyebrow">YOUR ACCOUNT</p>
      <h2 id={headingId} className="text-[22px] md:text-[26px]">
        Account details
      </h2>

      {editing ? (
        <EditForm user={user} updateProfile={updateProfile} onDone={finishEditing} />
      ) : (
        <>
          <dl className="mt-5 grid gap-4 text-[14px] md:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-(--muted)">Name</dt>
              <dd className="mt-1 break-words">{user.name}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-(--muted)">Email address</dt>
              <dd className="mt-1 break-all">{user.email}</dd>
            </div>
          </dl>
          {saved && (
            <p role="status" className="mt-4 text-[13px] font-semibold text-(--ink)">
              Your details were saved.
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-2.5">
            <button
              ref={editButton}
              type="button"
              className="button button-outline"
              onClick={() => {
                setSaved(false);
                setEditing(true);
              }}
            >
              Edit details
            </button>
            <button
              type="button"
              className="button button-outline"
              onClick={() => setDeleting(true)}
            >
              Delete account
            </button>
          </div>
        </>
      )}

      <DeleteDialog open={deleting} onClose={() => setDeleting(false)} onDeleted={onDeleted} />
    </section>
  );
}

function EditForm({ user, updateProfile, onDone }) {
  const formRef = useRef(null);
  const [values, setValues] = useState({ name: user.name, email: user.email });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    formRef.current?.querySelector('input')?.focus();
  }, []);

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
    if (saving) return;
    const fields = {};
    if (!values.name.trim()) fields.name = 'Enter your name.';
    if (!values.email.trim()) fields.email = 'Enter your email address.';
    if (Object.keys(fields).length) {
      setErrors(fields);
      setError('Please check the highlighted fields.');
      focusInvalid(formRef.current);
      return;
    }
    if (values.name.trim() === user.name && values.email.trim().toLowerCase() === user.email) {
      onDone(false);
      return;
    }
    setSaving(true);
    setError('');
    const result = await updateProfile(values);
    if (result.ok) {
      onDone(true);
      return;
    }
    setSaving(false);
    // An expired session was already cleared, and the protected page is about to redirect.
    if (result.sessionLost) return;
    setErrors(result.fields || {});
    setError(result.error);
    if (result.fields) focusInvalid(formRef.current);
  }

  return (
    <form ref={formRef} className="mt-5" onSubmit={submit} noValidate aria-busy={saving}>
      {error && (
        <div className="form-alert" role="alert">
          {error}
        </div>
      )}
      <FormField
        name="account-name"
        label="Your name"
        autoComplete="name"
        required
        maxLength={60}
        {...field('name')}
      />
      <FormField
        name="account-email"
        label="Email address"
        type="email"
        autoComplete="email"
        required
        maxLength={254}
        {...field('email')}
      />
      <div className="flex flex-wrap gap-2.5">
        <button
          type="submit"
          className="button aria-disabled:cursor-progress aria-disabled:opacity-70"
          aria-disabled={saving}
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
        <button
          type="button"
          className="button button-outline"
          disabled={saving}
          onClick={() => onDone(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function DeleteDialog({ open, onClose, onDeleted }) {
  const { deleteAccount } = useAuth();
  const { notify } = useApp();
  const navigate = useNavigate();
  const ref = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [busy, setBusy] = useState(false);

  // The native modal keeps keyboard focus inside the dialog and restores it after closing.
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) {
      dialog.showModal();
      // showModal() focuses the first control, which is the close button. The password is
      // what the person needs next, and nothing is deleted until they submit it.
      dialog.querySelector('input')?.focus();
    } else if (!open && dialog.open) dialog.close();
    if (!open) {
      setPassword('');
      setError('');
      setFieldError('');
    }
  }, [open]);

  const close = () => {
    if (!busy) onClose();
  };

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!password) {
      setFieldError('Enter your password.');
      ref.current.querySelector('input')?.focus();
      return;
    }
    setBusy(true);
    setError('');
    setFieldError('');
    const result = await deleteAccount(password);
    if (result.ok) {
      // The session is already cleared. Closing first keeps the page from freezing behind
      // an open modal while it unmounts.
      onClose();
      notify('Your account has been deleted.');
      if (onDeleted) onDeleted();
      else navigate('/', { replace: true });
      return;
    }
    setBusy(false);
    if (result.sessionLost) {
      onClose();
      return;
    }
    // INCORRECT_PASSWORD comes with a field message; other errors, such as owning clubs or
    // events (ACCOUNT_HAS_DEPENDENCIES) or an unreachable server, are about the whole request.
    if (result.fields?.password) {
      setFieldError(result.fields.password);
      ref.current.querySelector('input')?.focus();
    } else {
      setError(result.error);
    }
  }

  return (
    <dialog
      ref={ref}
      className="confirm-dialog p-7 md:p-[35px]"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <button
        type="button"
        className="icon-button dialog-close"
        aria-label="Close account deletion"
        onClick={close}
      >
        <Icon name="close" />
      </button>
      <span className="dialog-symbol">
        <Icon name="close" size={27} />
      </span>
      <h2 id={titleId}>Delete your account?</h2>
      <p id={descriptionId}>
        This permanently removes your account and your RSVPs. You can’t delete it while you still
        manage clubs or events. Enter your password to confirm.
      </p>
      <form className="mt-5" onSubmit={submit} noValidate aria-busy={busy}>
        {error && (
          <div className="form-alert" role="alert">
            {error}
          </div>
        )}
        <FormField
          name="delete-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={128}
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setFieldError('');
            setError('');
          }}
          error={fieldError}
        />
        <div className="dialog-actions mt-[27px] flex justify-end gap-2.5">
          <button type="button" className="button button-outline" onClick={close}>
            Keep my account
          </button>
          <button
            type="submit"
            className="button button-danger aria-disabled:cursor-progress aria-disabled:opacity-70"
            aria-disabled={busy}
          >
            {busy ? 'Deleting…' : 'Delete account'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
