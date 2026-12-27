/** The browser's own file button is in the browser's language, so it is covered by ours. */
export function FileButton({ id, busy, pick }: { id: string; busy: boolean; pick: (file: File) => void }) {
  return (
    <span className={busy ? 'choice pick busy' : 'choice pick'}>
      {busy ? 'ກຳລັງບັນທຶກ' : 'ເລືອກຮູບ'}
      <input
        id={id}
        type="file"
        accept="image/*"
        title=""
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) pick(file);
        }}
      />
    </span>
  );
}
