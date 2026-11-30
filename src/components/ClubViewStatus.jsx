export default function ClubViewStatus({ error, reload }) {
  return (
    <div className="campus-container page-shell">
      {error ? (
        <div className="empty-state" role="alert">
          <h2>Club information could not be loaded</h2>
          <p>{error.message}</p>
          <button className="button button-outline" onClick={reload}>
            Try again
          </button>
        </div>
      ) : (
        <p role="status">Loading clubs and events…</p>
      )}
    </div>
  );
}
