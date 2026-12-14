import { MAX_PURCHASE_QUANTITY } from '../../shared/smartCatch/TmcSmartCatch';

/** Quantity field plus `Buy` button, used by the panel and by the preset editor. */
export function createBuyControls(label: string, quantity: string, disabled: boolean,
  onQuantity: (value: string) => void, onBuy: (value: string) => void): HTMLElement {
  const controls = document.createElement('div');
  controls.className = 'tmc-smart-catch-buy';
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '1';
  input.max = String(MAX_PURCHASE_QUANTITY);
  input.value = quantity;
  input.setAttribute('aria-label', `Quantity of ${label} to buy`);
  input.addEventListener('input', () => onQuantity(input.value));
  const buy = document.createElement('button');
  buy.type = 'button';
  buy.className = 'tmc-button tmc-button-secondary tmc-smart-catch-small';
  buy.textContent = 'Buy';
  buy.title = 'Sends !pokeshop with this quantity';
  buy.disabled = disabled;
  buy.addEventListener('click', () => onBuy(input.value));
  controls.append(input, buy);
  return controls;
}
