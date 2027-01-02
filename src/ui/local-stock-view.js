const GOODS = { wood: 'Holz', stone: 'Stein', fish: 'Fisch' };

function text(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function renderSlots(row, count, capacity, prefix = '') {
  const label = prefix + count + '/' + capacity;
  const number = row.querySelector('b');
  if (number.textContent === label) return;
  number.textContent = label;
  row.dataset.full = String(count >= capacity);
  const slots = row.querySelector('span');
  if (slots.children.length !== capacity) {
    slots.replaceChildren(...Array.from({ length: capacity }, () => row.ownerDocument.createElement('i')));
  }
  for (let i = 0; i < capacity; i++) slots.children[i].classList.toggle('occupied', i < count);
}

export function renderLocalStock(panel, stock, huntingGoods) {
  const box = panel.querySelector('[data-context-stock]');
  if (!box) return;
  box.hidden = !stock;
  if (!stock) return;
  const { capacity, goods, full } = stock;
  box.dataset.full = String(full);
  const row = box.querySelector('[data-stock-row]');
  const table = box.querySelector('[data-hunting-goods]');
  row.hidden = Boolean(huntingGoods);
  table.hidden = !huntingGoods;
  const title = full ? 'Lager voll' : 'Lager';
  if (huntingGoods) {
    text(table.querySelector('[data-stock-heading]'), title);
    for (const tr of table.tBodies[0].rows) {
      const { stored, inTransit, delivered } = huntingGoods[tr.dataset.huntGood];
      renderSlots(tr.cells[1], stored, capacity);
      text(tr.cells[2], String(inTransit));
      text(tr.cells[3], String(delivered));
    }
  } else {
    const [name] = Object.keys(goods);
    text(row.querySelector('strong'), title);
    if (row.dataset.resource !== name) {
      row.dataset.resource = name;
      row.querySelector('img').src = './assets/icons/resources/' + name + '.png';
    }
    renderSlots(row, goods[name].stored, capacity, GOODS[name] + ' ');
  }
}
