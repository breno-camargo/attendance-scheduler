'use client';

import AppSelect, { type SelectOption } from '@/components/ui/AppSelect';

interface FilterSelectProps {
  id: string;
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  searchable?: boolean;
}

export default function FilterSelect({ onChange, ...props }: FilterSelectProps) {
  return (
    <AppSelect
      {...props}
      onValueChange={onChange}
      searchPlaceholder="Buscar técnico..."
      revealMenuOnOpen
    />
  );
}
