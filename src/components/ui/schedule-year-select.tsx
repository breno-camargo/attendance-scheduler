import AppSelect from './AppSelect';
import styles from './schedule-year-select.module.css';

const scheduleYears = Array.from({ length: 81 }, (_, offset) => 2020 + offset);

interface ScheduleYearSelectProps {
  year: number;
  onChange: (year: number) => void;
}

export default function ScheduleYearSelect({ year, onChange }: ScheduleYearSelectProps) {
  return (
    <label className={styles.label}>
      <span>Ano da agenda</span>
      <AppSelect
        ariaLabel="Ano da agenda"
        value={String(year)}
        onValueChange={(value) => onChange(Number(value))}
        options={scheduleYears.map((option) => ({ value: String(option), label: String(option) }))}
        className={styles.yearSelect}
        centerValue
        searchable
        searchPlaceholder="Buscar ano..."
      />
    </label>
  );
}
