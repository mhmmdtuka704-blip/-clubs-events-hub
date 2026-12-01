import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext.jsx';
import { useApp } from '../context/AppContext.jsx';
import FormField, { focusInvalid } from './FormField.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';

const fields = [
  ['name', 'Club name', { maxLength: 100 }],
  ['category', 'Category', { maxLength: 60 }],
  ['initials', 'Initials', { maxLength: 8 }],
  ['members', 'Member count', { type: 'number', min: 0, max: 2147483647 }],
  ['tagline', 'Tagline', { maxLength: 160 }],
  ['description', 'Description', { as: 'textarea', maxLength: 4000 }],
  ['contact', 'Public contact email', { type: 'email', maxLength: 254 }],
  ['founded', 'Year founded', { type: 'number', min: 1000, max: 9999 }],
];

export default function ClubManagement({ club, onUpdated }) {
  const { user, request, status } = useAuth();
  const { notify } = useApp();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  if (!user)
    return !club && status === 'anonymous' ? (
      <Link className="text-link" to="/login?returnTo=%2F%23clubs">
        Sign in to create a club
      </Link>
    ) : null;
  if (club && user.id !== club.ownerId) return null;
  const path = club ? '/clubs/' + encodeURIComponent(club.id) : '/clubs';

  async function save(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    values.members = Number(values.members);
    values.founded = Number(values.founded);
    setPending(true);
    setError(null);
    try {
      // Send only edited fields so an unrelated change in another tab survives.
      const body = club
        ? Object.fromEntries(
            Object.entries(values).filter(([key, value]) => value !== editing[key]),
          )
        : values;
      if (Object.keys(body).length) {
        const saved = await request(path, { method: club ? 'PATCH' : 'POST', body });
        notify(club ? 'Club profile updated.' : 'Club created.');
        if (club) onUpdated();
        else navigate('/clubs/' + encodeURIComponent(saved.id));
      }
      setEditing(false);
    } catch (problem) {
      setError(problem);
      focusInvalid(form);
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    setConfirming(false);
    setPending(true);
    setError(null);
    try {
      await request(path, { method: 'DELETE' });
      notify('Club deleted.');
      navigate('/#clubs', { replace: true });
    } catch (problem) {
      setError(problem);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="my-5">
      {error && (
        <p role="alert" className="field-error">
          {error.message}
        </p>
      )}
      {editing ? (
        <form className="form-panel max-w-2xl p-5" onSubmit={save}>
          <h2>{club ? 'Edit club' : 'Create a club'}</h2>
          {fields.map(([key, label, options]) => (
            <FormField
              key={key}
              name={key}
              label={label}
              {...options}
              required
              autoFocus={key === 'name'}
              defaultValue={editing[key] ?? (key === 'members' ? 0 : '')}
              error={error?.fields?.[key]}
            />
          ))}
          <div className="flex flex-wrap gap-3">
            <button className="button" disabled={pending}>
              {pending ? 'Saving…' : 'Save club'}
            </button>
            <button
              className="button button-outline"
              type="button"
              disabled={pending}
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-3">
          <button
            className="button button-outline"
            disabled={pending}
            onClick={() => {
              setError(null);
              setEditing(club ?? {});
            }}
          >
            {club ? 'Edit club' : 'Create a club'}
          </button>
          {club && (
            <button
              className="button button-outline"
              disabled={pending}
              onClick={() => setConfirming(true)}
            >
              {pending ? 'Deleting…' : 'Delete club'}
            </button>
          )}
        </div>
      )}
      {club && (
        <ConfirmDialog
          open={confirming}
          title="Delete this club?"
          description={club.name}
          cancelLabel="Keep club"
          confirmLabel="Delete club"
          onConfirm={remove}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
