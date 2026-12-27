export function Stepper({ value, change, min = 1, max }: { value: number; change: (n: number) => void; min?: number; max: number }) {
  return (
    <div className="stepper">
      <button type="button" aria-label="ຫຼຸດ" disabled={value <= min} onClick={() => change(value - 1)}>
        −
      </button>
      <span aria-live="polite">{value}</span>
      <button type="button" aria-label="ເພີ່ມ" disabled={value >= max} onClick={() => change(value + 1)}>
        +
      </button>
    </div>
  );
}
