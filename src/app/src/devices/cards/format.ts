const numberFormat = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** A number written the French way: 21,5. */
export const formatNumber = (value: number | string): string => {
    const number = Number(value);
    return Number.isNaN(number) ? String(value) : numberFormat.format(number);
};
