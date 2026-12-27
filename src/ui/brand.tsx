/** The HAKMAAN mark. Only on the sign-in pages of the POS and on Admin. */
export function Brand({ admin }: { admin?: boolean }) {
  return (
    <p className="logo">
      <svg className="mark" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="currentColor" d="M10 4h28a6 6 0 0 1 6 6v9a5 5 0 0 0 0 10v9a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6v-9a5 5 0 0 0 0-10v-9a6 6 0 0 1 6-6z" />
        <path fill="var(--brand)" d="M17.5 19.6 25.6 13H30v22h-5.6V20.4l-4 3z" />
      </svg>
      {admin ? (
        <span>
          <b>HAKMAAN</b> <em>Admin</em>
        </span>
      ) : (
        <span>
          <b>HAKMAAN</b>
          <small>ແຮກໝານ</small>
        </span>
      )}
    </p>
  );
}
