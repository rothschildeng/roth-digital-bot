// Deposit bonus tiers. One table feeds the deposit buttons, the deposit screen,
// the stored deposit record and the wallet credit, so the total a buyer sees is
// exactly the total that lands in their wallet.
export const DEPOSIT_BONUS = { 30: 4, 50: 6, 100: 12, 150: 18, 200: 25 };

export const DEPOSIT_TIERS = Object.entries(DEPOSIT_BONUS).map(([amount, bonus]) => ({
  amount: Number(amount),
  bonus,
}));

export function bonusFor(amount) {
  return DEPOSIT_BONUS[Number(amount)] || 0;
}

// { amount, bonus, total } — total is what gets credited.
export function depositTotals(amount) {
  const paid = Number(amount) || 0;
  const bonus = bonusFor(paid);
  return { amount: paid, bonus, total: paid + bonus };
}
