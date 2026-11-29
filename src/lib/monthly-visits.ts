export function parseMonthlyVisits(value: string | number): number {
  return typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value;
}

export function monthlyVisitsAverage(contract: {
  visitsPerMonth: number;
  monthlyExtraVisitInJanuary?: boolean | null;
}): number {
  return contract.visitsPerMonth + (contract.monthlyExtraVisitInJanuary == null ? 0 : 0.5);
}

export function monthlyVisitSettings(data: {
  visitsPerMonth: number;
  monthlyExtraVisitInJanuary?: boolean;
}) {
  return {
    visitsPerMonth: Math.floor(data.visitsPerMonth),
    monthlyExtraVisitInJanuary:
      data.visitsPerMonth % 1 === 0.5 ? (data.monthlyExtraVisitInJanuary ?? null) : null,
  };
}
