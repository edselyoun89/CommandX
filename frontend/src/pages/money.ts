import { locale } from '../locale'
export const rub = (price: string) =>
  Number(price).toLocaleString(locale, {
    minimumFractionDigits: Number.isInteger(Number(price)) ? 0 : 2,
    maximumFractionDigits: 2,
  }) + ' ₽'
