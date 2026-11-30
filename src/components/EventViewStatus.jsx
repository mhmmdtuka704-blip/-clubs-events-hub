import Icon from './Icon.jsx';

/**
 * Reusable mobile-first status feedback for Event List and Event Details views.
 * Renders an accessible loading indicator or an error state with a retry button.
 */
export default function EventViewStatus({
  error,
  onRetry,
  loadingLabel = 'Loading campus events…',
  errorTitle = 'Events could not be loaded',
  shell = true,
}) {
  const content = error ? (
    <div
      className="empty-state flex flex-col items-center gap-3 px-5 py-10 text-center sm:px-8"
      role="alert"
    >
      <Icon name="calendar" size={30} />
      <h2>{errorTitle}</h2>
      <p>{error.message || 'We could not reach the campus calendar right now.'}</p>
      {onRetry && (
        <button className="button button-outline mt-1" type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  ) : (
    <div
      className="flex items-center justify-center rounded-xl border border-(--line) bg-(--paper) px-5 py-12 text-sm font-medium text-(--muted) sm:py-16"
      role="status"
      aria-live="polite"
    >
      {loadingLabel}
    </div>
  );

  if (!shell) return content;
  return <div className="campus-container page-shell">{content}</div>;
}
