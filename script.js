/* =====================================================================
   Expense & Budget Visualizer — script.js
   Vanilla JavaScript only. No frameworks.

   Table of contents
   ─────────────────
   1.  Constants & app state
   2.  Local Storage helpers
   3.  Utility functions  (formatCurrency, formatDate)
   4.  Theme  (dark / light mode)
   5.  Form validation & adding a transaction
   6.  Deleting a transaction
   7.  Rendering the transaction list
   8.  Total balance
   9.  Pie chart  (Chart.js)
   10. Monthly summary
   11. Sort dropdown
   12. App boot  (init)
   ===================================================================== */


/* ── 1. Constants & app state ─────────────────────────────────────── */

// Keys used to read / write Local Storage
const LS_TRANSACTIONS = 'ebv_transactions';
const LS_THEME        = 'ebv_theme';

// In-memory copy of all saved transactions.
// Every change is immediately mirrored to Local Storage.
let transactions = [];

// Which sort option is active right now
let currentSort = 'default';

// Chart.js instance — kept here so we can update it in-place
let spendingChart = null;

// The three categories the app knows about, plus their chart colours
const CATEGORIES  = ['Food', 'Transport', 'Fun'];
const CAT_COLOURS = {
  Food:      '#f6ad55',
  Transport: '#63b3ed',
  Fun:       '#b794f4',
};


/* ── 2. Local Storage helpers ─────────────────────────────────────── */

// Read the saved array from storage, or return [] if nothing is there yet.
function loadTransactions() {
  const raw = localStorage.getItem(LS_TRANSACTIONS);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    // Corrupted data — start clean
    return [];
  }
}

// Write the current in-memory array back to storage.
function saveTransactions() {
  localStorage.setItem(LS_TRANSACTIONS, JSON.stringify(transactions));
}


/* ── 3. Utility functions ─────────────────────────────────────────── */

// Format a plain number as a dollar string, e.g. 1234.5 → "$1,234.50"
function formatCurrency(amount) {
  return new Intl.NumberFormat('en-US', {
    style:                 'currency',
    currency:              'USD',
    minimumFractionDigits: 2,
  }).format(amount);
}

// Turn "YYYY-MM-DD" into something like "Nov 25, 2026".
// We append 'T00:00:00' so the browser treats it as local midnight,
// not UTC (which can shift the display date by one day).
function formatDate(isoDate) {
  const d = new Date(isoDate + 'T00:00:00');
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day:   'numeric',
    year:  'numeric',
  });
}


/* ── 4. Theme (dark / light mode) ────────────────────────────────── */

// Grab the toggle button defined in index.html
const themeToggleBtn = document.getElementById('themeToggleBtn');

// Apply a theme and update the button icon to match.
function applyTheme(theme) {
  if (theme === 'dark') {
    document.body.classList.add('dark');
    themeToggleBtn.textContent = '☀️';
    themeToggleBtn.setAttribute('aria-label', 'Switch to light mode');
  } else {
    document.body.classList.remove('dark');
    themeToggleBtn.textContent = '🌙';
    themeToggleBtn.setAttribute('aria-label', 'Switch to dark mode');
  }
}

// Read the saved preference (default: light) and apply it straight away.
// Called before the first render so there is no colour "flash".
function initTheme() {
  const saved = localStorage.getItem(LS_THEME) || 'light';
  applyTheme(saved);
}

// When the user clicks the toggle, flip the theme and persist it.
themeToggleBtn.addEventListener('click', () => {
  const isDark   = document.body.classList.contains('dark');
  const newTheme = isDark ? 'light' : 'dark';
  applyTheme(newTheme);
  localStorage.setItem(LS_THEME, newTheme);

  // Chart.js does not react to CSS variable changes on its own,
  // so we redraw the chart with the correct text colours.
  renderChart();
});


/* ── 5. Form validation & adding a transaction ────────────────────── */

// All form-related elements (IDs match index.html exactly)
const transactionForm = document.getElementById('transactionForm');
const itemNameEl      = document.getElementById('itemName');
const itemAmountEl    = document.getElementById('itemAmount');
const itemCategoryEl  = document.getElementById('itemCategory');
const formErrorEl     = document.getElementById('formError');

// Show a red error message above the form.
function showError(message) {
  formErrorEl.textContent = message;
  formErrorEl.classList.remove('hidden');
}

// Hide the error message.
function hideError() {
  formErrorEl.textContent = '';
  formErrorEl.classList.add('hidden');
}

// Handle form submission
transactionForm.addEventListener('submit', function (event) {
  // Stop the browser from refreshing the page
  event.preventDefault();
  hideError();

  // --- Read & trim the values ---
  const name      = itemNameEl.value.trim();
  const amountRaw = itemAmountEl.value.trim();
  const category  = itemCategoryEl.value;

  // --- Validate: name ---
  if (!name) {
    showError('Please enter an item name.');
    itemNameEl.focus();
    return;
  }

  // --- Validate: amount present ---
  if (!amountRaw) {
    showError('Please enter an amount.');
    itemAmountEl.focus();
    return;
  }

  // --- Validate: amount is a positive number ---
  const amount = parseFloat(amountRaw);
  if (isNaN(amount) || amount <= 0) {
    showError('Amount must be a positive number, e.g. 12.50.');
    itemAmountEl.focus();
    return;
  }

  // --- Validate: category selected ---
  if (!category) {
    showError('Please select a category.');
    itemCategoryEl.focus();
    return;
  }

  // --- Build the transaction object ---
  var newTransaction = {
    id:       Date.now(),            // unique numeric ID (timestamp)
    name:     name,
    amount:   amount,
    category: category,
    date:     new Date().toISOString().slice(0, 10), // "YYYY-MM-DD"
  };

  // Add to the front of the array so the newest item appears first
  transactions.unshift(newTransaction);
  saveTransactions();

  // Refresh every part of the UI that depends on the transaction list
  updateUI();

  // Clear the form and return focus to the first field
  transactionForm.reset();
  itemNameEl.focus();
});


/* ── 6. Deleting a transaction ───────────────────────────────────── */

// Remove the transaction with the given id, persist, and redraw.
function deleteTransaction(id) {
  // Filter out the item that matches — keep everything else
  transactions = transactions.filter(function (t) {
    return t.id !== id;
  });
  saveTransactions();
  updateUI();
}


/* ── 7. Rendering the transaction list ───────────────────────────── */

const transactionList = document.getElementById('transactionList');
const emptyState      = document.getElementById('emptyState');

// Return a copy of transactions sorted by the current sort option.
// We sort a copy (.slice()) so the original insertion order is preserved.
function getSortedTransactions() {
  var list = transactions.slice();

  if (currentSort === 'amount-asc') {
    list.sort(function (a, b) { return a.amount - b.amount; });
  } else if (currentSort === 'amount-desc') {
    list.sort(function (a, b) { return b.amount - a.amount; });
  } else if (currentSort === 'category') {
    list.sort(function (a, b) { return a.category.localeCompare(b.category); });
  }
  // 'default' keeps the unshift order (newest first)

  return list;
}

// Build one <li> element for a transaction.
// We use DOM methods (not innerHTML) to safely handle any user-typed text.
function createTransactionElement(transaction) {
  var li = document.createElement('li');
  li.className  = 'transaction-item';
  li.dataset.id = transaction.id;

  // ── Colour dot ──────────────────────────────────────────────────
  // CSS classes like .dot-Food live in style.css
  var dot = document.createElement('span');
  dot.className = 'transaction-dot dot-' + transaction.category;
  dot.setAttribute('aria-hidden', 'true');

  // ── Info block (name + date) ─────────────────────────────────────
  var info = document.createElement('div');
  info.className = 'transaction-info';

  var nameEl = document.createElement('p');
  nameEl.className   = 'transaction-name';
  nameEl.textContent = transaction.name;   // textContent is XSS-safe

  var metaEl = document.createElement('p');
  metaEl.className   = 'transaction-meta';
  metaEl.textContent = formatDate(transaction.date);

  info.appendChild(nameEl);
  info.appendChild(metaEl);

  // ── Category badge ───────────────────────────────────────────────
  // CSS classes like .badge-Food live in style.css
  var badge = document.createElement('span');
  badge.className   = 'category-badge badge-' + transaction.category;
  badge.textContent = transaction.category;

  // ── Amount ───────────────────────────────────────────────────────
  var amountEl = document.createElement('span');
  amountEl.className   = 'transaction-amount';
  amountEl.textContent = formatCurrency(transaction.amount);

  // ── Delete button ────────────────────────────────────────────────
  var deleteBtn = document.createElement('button');
  deleteBtn.className = 'btn btn-delete';
  deleteBtn.textContent = 'Delete';
  deleteBtn.setAttribute('aria-label', 'Delete ' + transaction.name);

  // Capture transaction.id in a closure so each button knows which
  // transaction to delete when clicked.
  deleteBtn.addEventListener('click', function () {
    deleteTransaction(transaction.id);
  });

  li.append(dot, info, badge, amountEl, deleteBtn);
  return li;
}

// Wipe and rebuild the entire <ul> from the current array.
function renderTransactionList() {
  transactionList.innerHTML = '';  // clear all existing rows

  var sorted = getSortedTransactions();

  if (sorted.length === 0) {
    emptyState.classList.remove('hidden');
  } else {
    emptyState.classList.add('hidden');
    sorted.forEach(function (t) {
      transactionList.appendChild(createTransactionElement(t));
    });
  }
}


/* ── 8. Total balance ─────────────────────────────────────────────── */

const totalBalanceEl = document.getElementById('totalBalance');

function renderBalance() {
  var total = transactions.reduce(function (sum, t) {
    return sum + t.amount;
  }, 0);
  totalBalanceEl.textContent = formatCurrency(total);
}


/* ── 9. Pie chart ─────────────────────────────────────────────────── */

const chartCanvas = document.getElementById('spendingChart');
const chartEmpty  = document.getElementById('chartEmpty');

// Sum spending per category from the full transaction list.
function getCategoryTotals() {
  var totals = { Food: 0, Transport: 0, Fun: 0 };
  transactions.forEach(function (t) {
    totals[t.category] += t.amount;
  });
  return totals;
}

function renderChart() {
  var totals = getCategoryTotals();
  var data   = CATEGORIES.map(function (cat) { return totals[cat]; });
  var grand  = data.reduce(function (s, v) { return s + v; }, 0);

  // No data yet — hide the canvas and show the placeholder text
  if (grand === 0) {
    chartCanvas.classList.add('hidden');
    chartEmpty.classList.remove('hidden');
    if (spendingChart) {
      spendingChart.destroy();
      spendingChart = null;
    }
    return;
  }

  chartCanvas.classList.remove('hidden');
  chartEmpty.classList.add('hidden');

  // Pick a legend label colour that works for the active theme
  var isDark    = document.body.classList.contains('dark');
  var labelClr  = isDark ? '#f1f5f9' : '#1a202c';
  var borderClr = isDark ? '#1e293b' : '#ffffff';

  if (spendingChart) {
    // Update the existing chart in-place for a smooth animation
    spendingChart.data.datasets[0].data        = data;
    spendingChart.data.datasets[0].borderColor = borderClr;
    spendingChart.options.plugins.legend.labels.color = labelClr;
    spendingChart.update();
  } else {
    // First render — create a brand-new Chart instance
    spendingChart = new Chart(chartCanvas, {
      type: 'pie',
      data: {
        labels: CATEGORIES,
        datasets: [{
          data:            data,
          backgroundColor: CATEGORIES.map(function (c) { return CAT_COLOURS[c]; }),
          borderColor:     borderClr,
          borderWidth:     3,
          hoverOffset:     10,
        }],
      },
      options: {
        responsive: true,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color:          labelClr,
              font:           { size: 13 },
              padding:        16,
              usePointStyle:  true,
            },
          },
          tooltip: {
            callbacks: {
              // Show dollar amount and percentage in each tooltip
              label: function (context) {
                var value = context.parsed;
                var pct   = ((value / grand) * 100).toFixed(1);
                return ' ' + context.label + ': ' + formatCurrency(value) + ' (' + pct + '%)';
              },
            },
          },
        },
      },
    });
  }
}


/* ── 10. Monthly summary ──────────────────────────────────────────── */

const monthPickerEl  = document.getElementById('monthPicker');
const summaryTotalEl = document.getElementById('summaryTotal');
const summaryMonthEl = document.getElementById('summaryMonthLabel');

function renderMonthlySummary() {
  var selected = monthPickerEl.value;  // "YYYY-MM" or empty string

  if (!selected) {
    summaryTotalEl.textContent = formatCurrency(0);
    summaryMonthEl.textContent = 'this month';
    return;
  }

  // Every transaction stores its date as "YYYY-MM-DD",
  // so checking startsWith("YYYY-MM") is enough to match the month.
  var monthTotal = transactions
    .filter(function (t) { return t.date.startsWith(selected); })
    .reduce(function (sum, t) { return sum + t.amount; }, 0);

  summaryTotalEl.textContent = formatCurrency(monthTotal);

  // Turn "YYYY-MM" into a readable label like "November 2026"
  var parts = selected.split('-');
  var year  = parseInt(parts[0], 10);
  var month = parseInt(parts[1], 10) - 1;  // Date months are 0-based
  var label = new Date(year, month, 1).toLocaleDateString('en-US', {
    month: 'long',
    year:  'numeric',
  });
  summaryMonthEl.textContent = label;
}

// Set the month picker to the current month on first load
function initMonthPicker() {
  var now   = new Date();
  var year  = now.getFullYear();
  var month = String(now.getMonth() + 1).padStart(2, '0');
  monthPickerEl.value = year + '-' + month;
}

// Recalculate whenever the user changes the selected month
monthPickerEl.addEventListener('change', function () {
  renderMonthlySummary();
});


/* ── 11. Sort dropdown ───────────────────────────────────────────── */

const sortSelect = document.getElementById('sortSelect');

sortSelect.addEventListener('change', function () {
  currentSort = sortSelect.value;
  // Only the list changes when sorting — balance and chart are unaffected
  renderTransactionList();
});


/* ── 12. Central UI update & app boot ────────────────────────────── */

// Call this after every add or delete to keep all parts of the page in sync.
function updateUI() {
  renderTransactionList();
  renderBalance();
  renderChart();
  renderMonthlySummary();
}

// Entry point — runs once when the browser finishes parsing the HTML.
function init() {
  initTheme();        // apply saved theme before anything renders (no flash)
  transactions = loadTransactions();  // pull saved data from Local Storage
  initMonthPicker();  // default the month picker to today's month
  updateUI();         // draw everything for the first time
}

init();
