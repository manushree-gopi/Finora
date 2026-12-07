import React, { useState, useEffect } from 'react';
import Login from './components/Login';
import Sidebar from './components/dashboard/Sidebar';
import Dashboard from './components/Dashboard';
import Analytics from './components/Analytics';
import Income from './components/Income';
import Budget from './components/Budget';
import SavingsGoals from './components/SavingsGoals';
import BorrowLend from './components/BorrowLend';
import Documents from './components/Documents';
import Reminders from './components/Reminders';
import Backup from './components/Backup';
import Account from './components/Account';
import ForgotPassword from './components/ForgotPassword';
import ResetPassword from './components/ResetPassword';
import DatePicker, { isFutureDate } from './components/DatePicker';
import BillAttach from './components/BillAttach';
import { PreviewModal, downloadStoredFile } from './components/FilePreview';
import { saveFile, syncPendingFiles } from './utils/fileStore';
import { useServerSync } from './utils/serverSync';
import {
  DOCUMENT_CATEGORIES,
  getFileType,
  newId,
  findExactDuplicate,
  planBillVersion
} from './utils/fileHelpers';
import {
  parseExpenseDate,
  formatDisplayDate,
  getTodayISO
} from './utils/dateUtils';
import {
  getSessionUser,
  logoutUser,
  switchAccountType,
  getViewConfig,
  getTypeTitle,
  normalizeType,
  safeGet,
  safeSet
} from './utils/accountTypes';

// Built-in expense categories
const DEFAULT_CATEGORIES = [
  'Food',
  'Transport',
  'Shopping',
  'Education',
  'Bills',
  'Entertainment',
  'Health'
];

// Safe loaders: never crash on corrupted / missing localStorage data
const loadList = (key) => {
  const value = safeGet(key, []);
  return Array.isArray(value) ? value : [];
};

const loadBudget = () => {
  const value = safeGet('budget', null);

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return {
      ...value,
      overall: Number(value.overall) || 0,
      categories:
        value.categories && typeof value.categories === 'object'
          ? value.categories
          : {}
    };
  }

  return { overall: 0, categories: {} };
};

// The reset link in the email looks like https://site/?reset=TOKEN
const readResetToken = () => {
  try {
    const token = new URLSearchParams(window.location.search).get('reset');
    return token ? token.trim() : '';
  } catch (error) {
    return '';
  }
};

function App() {
  // Logged-in user comes from the saved session, so refresh keeps you logged in
  const [currentUser, setCurrentUser] = useState(() => getSessionUser());
  const [activePage, setActivePage] = useState('Dashboard');
  const [showAccount, setShowAccount] = useState(false);
  const [authScreen, setAuthScreen] = useState('login'); // 'login' or 'forgot'
  const [resetToken, setResetToken] = useState(() => readResetToken());

  // Account type only changes what is SHOWN. Data is never deleted or filtered by it.
  const accountType = normalizeType(currentUser && currentUser.userType);
  const accountTitle = getTypeTitle(accountType); // 'Student' / 'Working Individual' / 'Expense Tracker Only'
  const view = getViewConfig(accountType);
  const allowedPages = view.sidebar;

  // If the current page is hidden for this account type, fall back to Dashboard
  const page = allowedPages.includes(activePage) ? activePage : 'Dashboard';

  const navigate = (target) => {
    if (allowedPages.includes(target)) {
      setShowAccount(false);
      setActivePage(target);
    }
  };

  const openAccount = () => setShowAccount(true);

  // Expense data
  const [expenses, setExpenses] = useState(() => loadList('expenses'));

  // Income data (saved in localStorage under the key "incomes")
  const [incomes, setIncomes] = useState(() => loadList('incomes'));

  // Budget data (saved in localStorage under the key "budget")
  const [budget, setBudget] = useState(() => loadBudget());

  // Savings goals (saved in localStorage under the key "savingsGoals")
  const [savingsGoals, setSavingsGoals] = useState(() => loadList('savingsGoals'));

  // Borrow & Lend records (saved in localStorage under the key "borrowLend")
  const [borrowLend, setBorrowLend] = useState(() => loadList('borrowLend'));

  // Document details (saved in localStorage under the key "documents").
  // The files themselves are stored in IndexedDB, not localStorage.
  const [documents, setDocuments] = useState(() => loadList('documents'));

  // Reminders (saved in localStorage under the key "reminders")
  const [reminders, setReminders] = useState(() => loadList('reminders'));

    // Server sync: loads the data from the server after login and saves every change.
  // Local account or server off: nothing changes, localStorage is used as before.
  const sync = useServerSync(currentUser ? currentUser.email : null, {
    expenses: { value: expenses, set: setExpenses },
    incomes: { value: incomes, set: setIncomes },
    budget: { value: budget, set: setBudget },
    savingsGoals: { value: savingsGoals, set: setSavingsGoals },
    borrowLend: { value: borrowLend, set: setBorrowLend },
    documents: { value: documents, set: setDocuments },
    reminders: { value: reminders, set: setReminders }
  });

  // Small status text shown next to the user name
  const syncLabel =
    sync.status === 'loading'
      ? 'Syncing...'
      : sync.status === 'offline'
        ? 'Offline (saved on this device)'
        : sync.unsynced
          ? 'Not synced yet'
          : '';

            // When the server data is loaded, upload the bill files that are still waiting.
  // The document details are on the server by then. Never throws.
  useEffect(() => {
    if (sync.status !== 'online') return;

    syncPendingFiles().catch(() => {});
  }, [sync.status]);

  // Form states
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(view.defaultCategory);
  const [customCategory, setCustomCategory] = useState('');
  const [expenseDate, setExpenseDate] = useState(getTodayISO());

  // Bill (PDF / photo) attached to the expense being added or edited
  const [billPayload, setBillPayload] = useState(null);
  const [expenseFileKey, setExpenseFileKey] = useState(0);

  // Bill shown in the preview window
  const [previewDoc, setPreviewDoc] = useState(null);
  const [editId, setEditId] = useState(null);
  const [isEditing, setIsEditing] = useState(false);

  // History search and filters
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('All');

  // Save everything (safeSet never throws, even if storage is full or blocked)
  useEffect(() => {
    safeSet('expenses', expenses);
  }, [expenses]);

  useEffect(() => {
    safeSet('incomes', incomes);
  }, [incomes]);

  useEffect(() => {
    safeSet('budget', budget);
  }, [budget]);

  useEffect(() => {
    safeSet('savingsGoals', savingsGoals);
  }, [savingsGoals]);

  useEffect(() => {
    safeSet('borrowLend', borrowLend);
  }, [borrowLend]);

  useEffect(() => {
    safeSet('documents', documents);
  }, [documents]);

  useEffect(() => {
    safeSet('reminders', reminders);
  }, [reminders]);

  // When the account type changes, use that type's default category in the form
  useEffect(() => {
    if (!isEditing) setCategory(view.defaultCategory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountType]);

  // Login / logout / switch account type
  const handleLogin = (user) => {
    setCurrentUser(user);
    setShowAccount(false);
    setActivePage('Dashboard');
  };

  const handleLogout = () => {
    logoutUser(); // only the session is removed, all data stays
    setCurrentUser(null);
    setShowAccount(false);
    setActivePage('Dashboard');
  };

  const handleSwitchType = (newType) => {
    if (!currentUser) return;

    const type = normalizeType(newType);

    switchAccountType(currentUser.email, type); // saves type only, no data touched
    setCurrentUser({ ...currentUser, userType: type });
    setShowAccount(false);
    setActivePage('Dashboard');
  };

  // Custom categories the user already created (taken from saved expenses)
  const customCategories = [
    ...new Set(expenses.map(e => e.category))
  ]
    .filter(
      c => c && c !== 'Other' && !DEFAULT_CATEGORIES.includes(c)
    )
    .sort();

  // Format custom category
  const formatCategory = (value) => {
    return value.charAt(0).toUpperCase() + value.slice(1);
  };

  // Bills attached to one expense.
  // ids are compared as text, so a bill linked from the Documents page
  // (where the id may be saved as text) is still found.
  const attachedDocsFor = (expenseId) =>
    documents
      .filter(
        d =>
          d &&
          d.link &&
          d.link.type === 'expense' &&
          String(d.link.id) === String(expenseId)
      )
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  // Picks a document category that matches the expense category
  const documentCategoryFor = (expenseCategory) => {
    if (DOCUMENT_CATEGORIES.includes(expenseCategory)) return expenseCategory;
    if (expenseCategory === 'Health') return 'Medical';
    return 'Receipts';
  };

  const clearExpenseFile = () => {
    setBillPayload(null);
    setExpenseFileKey(key => key + 1);
  };

  const downloadBill = async (doc) => {
    const problem = await downloadStoredFile(doc);

    if (problem) alert(problem);
  };

  const addExpense = async () => {
    if (
      !description.trim() ||
      !amount ||
      Number(amount) <= 0 ||
      (category === 'Other' && !customCategory.trim())
    ) {
      alert('Please enter a valid description and amount!');
      return;
    }

    // Reuse an existing category if the typed name already exists
    // (e.g. "rent" and "Rent" are treated as the same category)
    const typedCategory = formatCategory(customCategory.trim());

    const matchedCategory = [...DEFAULT_CATEGORIES, ...customCategories].find(
      c => c.toLowerCase() === typedCategory.toLowerCase()
    );

    const finalCategory =
      category === 'Other'
        ? matchedCategory || typedCategory
        : category;

    // Ask the user to recheck a future date before saving
    if (
      isFutureDate(expenseDate) &&
      !window.confirm(
        `The date ${formatDisplayDate(expenseDate)} is in the future. Do you want to save it anyway?`
      )
    ) {
      return;
    }

    // Remember the bill before the form is cleared
    const fileToAttach = billPayload;
    const billExpenseId = isEditing ? editId : Date.now();

    // Bill checks: stop exact duplicates, and number updated copies (Bill 2, 3)
    let billTitle = description.trim();
    let billVersionOf = null;

    if (fileToAttach) {
      const duplicate = fileToAttach.hash
        ? findExactDuplicate(fileToAttach.hash, documents)
        : null;

      if (duplicate) {
        alert(
          `Unable to upload: this bill is already saved as "${duplicate.title}".`
        );
        return;
      }

      if (fileToAttach.similar) {
        const plan = planBillVersion(fileToAttach.similar, documents);

        if (
          !window.confirm(
            `A bill with the same ${plan.reason} is already saved ("${fileToAttach.similar.doc.title}"). Save this one as "${plan.title}"?`
          )
        ) {
          return;
        }

        billTitle = plan.title;
        billVersionOf = plan.versionOf;
      }
    }

    if (isEditing) {
      setExpenses(prev =>
        prev.map(e =>
          e.id === editId
            ? {
                ...e,
                description: description.trim(),
                amount: Number(amount),
                category: finalCategory,
                date: expenseDate
              }
            : e
        )
      );

      setEditId(null);
      setIsEditing(false);
    } else {
      const newExpense = {
        id: billExpenseId,
        description: description.trim(),
        amount: Number(amount),
        category: finalCategory,
        date: expenseDate
      };

      setExpenses(prev => [...prev, newExpense]);
    }

    const billDetails = {
      title: billTitle,
      amount: Number(amount),
      category: documentCategoryFor(finalCategory),
      date: expenseDate
    };

    setDescription('');
    setAmount('');
    setCategory(view.defaultCategory);
    setCustomCategory('');
    setExpenseDate(getTodayISO());
    clearExpenseFile();

    // Save the bill: the file goes to IndexedDB, the details go to Documents
    if (fileToAttach) {
      try {
        const documentId = newId();

        await saveFile(documentId, fileToAttach.file);

        setDocuments(prev => [
          {
            id: documentId,
            title: billDetails.title,
            category: billDetails.category,
            date: billDetails.date,
            amount: billDetails.amount,
            notes: '',
            fileName: fileToAttach.file.name,
            fileType: getFileType(fileToAttach.file),
            fileSize: fileToAttach.file.size,
            uploadedAt: getTodayISO(),
            link: { type: 'expense', id: billExpenseId },
            hash: fileToAttach.hash,
            billNumber: fileToAttach.details ? fileToAttach.details.billNumber : '',
            billDate: fileToAttach.details ? fileToAttach.details.date : '',
            billAmount: fileToAttach.details ? fileToAttach.details.amount : 0,
            language: fileToAttach.details ? fileToAttach.details.language || '' : '',
            vendor: fileToAttach.details ? fileToAttach.details.vendor || '' : '',
            extractedText: (fileToAttach.text || '').trim().slice(0, 4000),
            versionOf: billVersionOf
          },
          ...prev
        ]);
      } catch (error) {
        alert(
          'The expense was saved, but the bill could not be stored. Your browser storage may be full or blocked.'
        );
      }
    }
  };

  // Delete Expense
  const deleteExpense = (id) => {
    const attachedCount = attachedDocsFor(id).length;

    const confirmDelete = window.confirm(
      attachedCount > 0
        ? 'Are you sure you want to delete this expense? The attached bill will stay in Documents.'
        : 'Are you sure you want to delete this expense?'
    );

    if (confirmDelete) {
      setExpenses(prev => prev.filter(e => e.id !== id));

      // Bills stay in Documents, but are no longer linked to this expense
      setDocuments(prev =>
        prev.map(d =>
          d &&
          d.link &&
          d.link.type === 'expense' &&
          String(d.link.id) === String(id)
            ? { ...d, link: null }
            : d
        )
      );

      if (editId === id) {
        cancelEdit();
      }
    }
  };

  // Edit Expense
  const editExpense = (expense) => {
    setDescription(expense.description);
    setAmount(String(expense.amount));

    if (
      DEFAULT_CATEGORIES.includes(expense.category) ||
      customCategories.includes(expense.category)
    ) {
      setCategory(expense.category);
      setCustomCategory('');
    } else {
      setCategory('Other');
      setCustomCategory(expense.category);
    }

    // Old records use M/D/YYYY, new ones YYYY-MM-DD. Convert either to YYYY-MM-DD.
    const savedDate = parseExpenseDate(expense.date);

    setExpenseDate(
      savedDate
        ? `${savedDate.getFullYear()}-${String(savedDate.getMonth() + 1).padStart(2, '0')}-${String(savedDate.getDate()).padStart(2, '0')}`
        : getTodayISO()
    );

    clearExpenseFile();
    setEditId(expense.id);
    setIsEditing(true);
    setActivePage('Expenses');

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Cancel editing
  const cancelEdit = () => {
    setDescription('');
    setAmount('');
    setCategory(view.defaultCategory);
    setCustomCategory('');
    setExpenseDate(getTodayISO());
    clearExpenseFile();
    setEditId(null);
    setIsEditing(false);
  };

  // The "+" button in the form heading: jump to the description box and focus it
  const focusExpenseForm = () => {
    try {
      const input = document.getElementById('expense-description-input');

      if (input) {
        input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        input.focus();
      }
    } catch (error) {
      // nothing to do: the form is still on the page
    }
  };

  // Total expenses
  const total = expenses.reduce(
    (sum, e) => sum + Number(e.amount || 0),
    0
  );

  // Category totals
  const categoryTotals = expenses.reduce((acc, expense) => {
    const categoryName = expense.category || 'Other';

    acc[categoryName] =
      (acc[categoryName] || 0) + Number(expense.amount || 0);

    return acc;
  }, {});

  // Highest spending category
  const highestCategory = Object.entries(categoryTotals)
    .sort((a, b) => b[1] - a[1])[0];

  // Average expense
  const averageExpense = expenses.length > 0
    ? total / expenses.length
    : 0;

  // Available categories for filter
  const availableCategories = [
    ...new Set(expenses.map(e => e.category))
  ].filter(Boolean);

  // Filter transactions
  const filteredExpenses = expenses.filter(expense => {
    const matchesSearch =
      (expense.description || '')
        .toLowerCase()
        .includes(searchTerm.toLowerCase());

    const matchesCategory =
      categoryFilter === 'All' ||
      expense.category === categoryFilter;

    let matchesDate = true;

    if (dateFilter !== 'All') {
      const expenseDate = parseExpenseDate(expense.date);

      if (!expenseDate) {
        matchesDate = false;
      } else {
        const today = new Date();
        today.setHours(23, 59, 59, 999);

        const startDate = new Date();
        startDate.setHours(0, 0, 0, 0);

        if (dateFilter === '7') {
          startDate.setDate(today.getDate() - 6);
        } else if (dateFilter === '30') {
          startDate.setDate(today.getDate() - 29);
        } else if (dateFilter === '365') {
          startDate.setDate(today.getDate() - 364);
        }

        matchesDate =
          expenseDate >= startDate &&
          expenseDate <= today;
      }
    }

    return matchesSearch && matchesCategory && matchesDate;
  });

  // Category icons
  const getCategoryIcon = (categoryName) => {
    const icons = {
      Food: '🍔',
      Transport: '🚗',
      Shopping: '🛍️',
      Education: '📚',
      Bills: '🧾',
      Entertainment: '🎬',
      Health: '🏥',
      Other: '💳'
    };

    return icons[categoryName] || '💳';
  };

  // Password reset link from the email (works logged in or not)
  if (resetToken) {
    const finishReset = () => {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch (error) {
        // nothing to do
      }

      setResetToken('');
      setAuthScreen('login');
    };

    return <ResetPassword token={resetToken} onDone={finishReset} />;
  }

  // Login / forgot password
  if (!currentUser) {
    if (authScreen === 'forgot') {
      return <ForgotPassword onBack={() => setAuthScreen('login')} />;
    }

    return (
      <Login
        onLogin={handleLogin}
        onForgot={() => setAuthScreen('forgot')}
      />
    );
  }

  return (
    <div className="dashboard-layout">

      <Sidebar
        activePage={page}
        setActivePage={navigate}
        userType={accountTitle}
        accountType={accountType}
        allowedPages={allowedPages}
        onSwitchType={handleSwitchType}
        onOpenAccount={openAccount}
        onLogout={handleLogout}
      />

      <main className="dashboard-main">

        <div className="dashboard-content">

          {/* Dashboard Header */}
          <header className="dashboard-header">

            <div>
              <h1>{showAccount ? 'Account' : page}</h1>
              <p>Welcome back! Manage your money smarter.</p>
            </div>

            <div className="dashboard-user">
              {currentUser.name}

              {syncLabel && (
                <small style={{ marginLeft: 8, opacity: 0.7 }}>
                  {syncLabel}
                </small>
              )}
            </div>

          </header>

          {showAccount ? (

            <Account user={currentUser} />

          ) : page === 'Dashboard' ? (

            <Dashboard
              budget={budget}
              reminders={reminders}
              onNavigate={navigate}
              expenses={expenses}
              incomes={incomes}
              savingsGoals={savingsGoals}
              borrowLend={borrowLend}
              userType={accountTitle}
              accountType={accountType}
              cards={view.cards}
            />

          ) : page === 'Expenses' ? (

            <section className="expense-section">

              {/* Section Heading */}
              <div className="section-title">
                <h2>Expense Management</h2>

                <p>
                  Track and manage your daily spending.
                </p>
              </div>

              {/* Summary Cards */}
              <div className="summary-grid">

                <div className="summary-card purple-card">
                  <span className="summary-label">
                    TOTAL EXPENSES
                  </span>

                  <h2>₹{total.toFixed(2)}</h2>
                  <p>↘ Your total spending</p>
                </div>

                <div className="summary-card blue-card">
                  <span className="summary-label">
                    TRANSACTIONS
                  </span>

                  <h2>{expenses.length}</h2>
                  <p>↗ Total records</p>
                </div>

                <div className="summary-card green-card">
                  <span className="summary-label">
                    TOP CATEGORY
                  </span>

                  <h2>
                    {highestCategory
                      ? highestCategory[0]
                      : 'No data'}
                  </h2>

                  <p>
                    ₹{highestCategory
                      ? highestCategory[1].toFixed(2)
                      : '0.00'}
                  </p>
                </div>

                <div className="summary-card orange-card">
                  <span className="summary-label">
                    AVERAGE EXPENSE
                  </span>

                  <h2>₹{averageExpense.toFixed(2)}</h2>
                  <p>Per transaction</p>
                </div>

              </div>

              {/* Add Expense Form */}
              <div className="premium-form">

                <div className="form-heading">

                  <div>
                    <span className="form-eyebrow">
                      TRANSACTION MANAGEMENT
                    </span>

                    <h3>
                      {isEditing
                        ? 'Update Transaction'
                        : 'Add New Expense'}
                    </h3>

                    <p>
                      Record and manage your spending easily.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="form-icon"
                    title="Add a new expense"
                    onClick={focusExpenseForm}
                    style={{ border: 'none', cursor: 'pointer', color: 'inherit' }}
                  >
                    ＋
                  </button>

                </div>

                <div className="form-fields">

                  <div className="form-field">
                    <label>Expense Description</label>

                    <input
                      id="expense-description-input"
                      type="text"
                      placeholder="e.g. Grocery shopping"
                      value={description}
                      onChange={e => setDescription(e.target.value)}
                    />
                  </div>

                  <div className="form-field">
                    <label>Amount (₹)</label>

                    <input
                      type="number"
                      placeholder="Enter amount"
                      min="0.01"
                      value={amount}
                      onChange={e => setAmount(e.target.value)}
                    />
                  </div>

                  <div className="form-field">
                    <label>Expense Category</label>

                    <select
                      value={category}
                      onChange={e => setCategory(e.target.value)}
                    >
                      <option value="Food">🍔 Food</option>
                      <option value="Transport">🚗 Transport</option>
                      <option value="Shopping">🛍️ Shopping</option>
                      <option value="Education">📚 Education</option>
                      <option value="Bills">🧾 Bills</option>
                      <option value="Entertainment">🎬 Entertainment</option>
                      <option value="Health">🏥 Health</option>

                      {customCategories.length > 0 && (
                        <optgroup label="My Categories">
                          {customCategories.map(c => (
                            <option key={c} value={c}>
                              🏷️ {c}
                            </option>
                          ))}
                        </optgroup>
                      )}

                      <option value="Other">＋ Other (add your own)</option>
                    </select>
                  </div>

                  {category === 'Other' && (
                    <div className="form-field">
                      <label>Your Category Name</label>

                      <input
                        type="text"
                        placeholder="e.g. Rent, Gym, Pets"
                        value={customCategory}
                        onChange={e =>
                          setCustomCategory(e.target.value)
                        }
                      />
                    </div>
                  )}

                  <div className="form-field">
                    <label>Expense Date</label>

                    <DatePicker
                      value={expenseDate}
                      onChange={setExpenseDate}
                      warnFuture
                    />
                  </div>

                  <div className="form-field">
                    <label>📎 Attach Bill (optional)</label>

                    <BillAttach
                      documents={documents}
                      amount={amount}
                      onAmountFound={setAmount}
                      onPickAmount={setAmount}
                      onChange={setBillPayload}
                      resetKey={expenseFileKey}
                    />

                    {isEditing && attachedDocsFor(editId).length > 0 && (
                      <small className="form-field-hint">
                        This expense already has{' '}
                        {attachedDocsFor(editId).length} attached{' '}
                        {attachedDocsFor(editId).length === 1 ? 'bill' : 'bills'}.
                        Choose another file to add one more.
                      </small>
                    )}
                  </div>

                </div>

                <button
                  className="premium-submit"
                  onClick={addExpense}
                >
                  {isEditing
                    ? '✓ Update Expense'
                    : '+ Add Expense'}
                </button>

                {isEditing && (
                  <button
                    className="cancel-edit-button"
                    onClick={cancelEdit}
                  >
                    Cancel Editing
                  </button>
                )}

              </div>

              {/* Category Summary */}
              <div className="category-summary">

                <h3>Category-wise Summary</h3>

                {Object.keys(categoryTotals).length === 0 ? (
                  <p>No category data available!</p>
                ) : (
                  Object.entries(categoryTotals).map(
                    ([categoryName, categoryAmount]) => (
                      <div
                        className="category-row"
                        key={categoryName}
                      >
                        <span>
                          {getCategoryIcon(categoryName)}{' '}
                          {categoryName}
                        </span>

                        <strong>
                          ₹{categoryAmount.toFixed(2)}
                        </strong>
                      </div>
                    )
                  )
                )}

              </div>

              {/* Premium Expense History */}
              <div className="history-section">

                <div className="history-heading">

                  <div>
                    <span className="history-eyebrow">
                      YOUR ACTIVITY
                    </span>

                    <h3>Recent Transactions</h3>

                    <p>
                      Search and manage your spending.
                    </p>
                  </div>

                  <span className="transaction-count">
                    {filteredExpenses.length} Transactions
                  </span>

                </div>

                {/* Search and Filters */}
                <div className="history-filters">

                  <input
                    type="text"
                    placeholder="🔍 Search expenses..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                  />

                  <select
                    value={categoryFilter}
                    onChange={e =>
                      setCategoryFilter(e.target.value)
                    }
                  >
                    <option value="All">All Categories</option>

                    {availableCategories.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}

                  </select>

                  <select
                    value={dateFilter}
                    onChange={e => setDateFilter(e.target.value)}
                  >
                    <option value="All">All Time</option>
                    <option value="7">Last 7 Days</option>
                    <option value="30">Last 30 Days</option>
                    <option value="365">Last 1 Year</option>
                  </select>

                </div>

                {/* Transaction List */}
                {filteredExpenses.length === 0 ? (

                  <div className="empty-message">
                    <span>💳</span>
                    <p>No matching transactions!</p>
                    <small>
                      Try changing your search or filters.
                    </small>
                  </div>

                ) : (

                  <div className="transaction-list">

                    {filteredExpenses
                      .slice()
                      .reverse()
                      .map(e => (

                        <div
                          className="transaction-card"
                          key={e.id}
                        >

                          <div className="transaction-left">

                            <div className="transaction-category-icon">
                              {getCategoryIcon(e.category)}
                            </div>

                            <div className="transaction-details">

                              <strong>{e.description}</strong>

                              <div className="transaction-meta">
                                <span>{e.category}</span>
                                <span>•</span>
                                <span>{formatDisplayDate(e.date)}</span>
                              </div>

                              {attachedDocsFor(e.id).length > 0 && (
                                <div className="transaction-attachments">
                                  {attachedDocsFor(e.id).map((doc, index, list) => (
                                    <button
                                      key={doc.id}
                                      className="attachment-chip"
                                      onClick={() => setPreviewDoc(doc)}
                                      title={doc.fileName}
                                    >
                                      📎 {list.length > 1 ? `Bill ${index + 1}` : 'Bill'}
                                    </button>
                                  ))}
                                </div>
                              )}

                            </div>

                          </div>

                          <div className="transaction-right">

                            <div className="transaction-amount">
                              - ₹{Number(e.amount).toFixed(2)}
                            </div>

                            <div className="transaction-actions">

                              <button
                                className="edit-button"
                                onClick={() => editExpense(e)}
                              >
                                Edit
                              </button>

                              <button
                                className="delete-button"
                                onClick={() => deleteExpense(e.id)}
                              >
                                Delete
                              </button>

                            </div>

                          </div>

                        </div>

                    ))}

                  </div>

                )}

              </div>

              {previewDoc && (
                <PreviewModal
                  doc={{ ...previewDoc, fileType: previewDoc.fileType || '' }}
                  onClose={() => setPreviewDoc(null)}
                  onDownload={downloadBill}
                />
              )}

            </section>

          ) : page === 'Backup' ? (

            <Backup />

          ) : page === 'Reminders' ? (

            <Reminders reminders={reminders} setReminders={setReminders} />

          ) : page === 'Analytics' ? (

            <Analytics
              expenses={expenses}
              borrowLend={borrowLend}
              savingsGoals={savingsGoals}
              documents={documents}
              showLoanSavings={allowedPages.includes('Borrow & Lend')}
            />

          ) : page === 'Documents' ? (

            <Documents
              documents={documents}
              setDocuments={setDocuments}
              expenses={expenses}
              loans={borrowLend}
            />

          ) : page === 'Borrow & Lend' ? (

            <BorrowLend
              records={borrowLend}
              setRecords={setBorrowLend}
              documents={documents}
              setDocuments={setDocuments}
            />

          ) : page === 'Savings Goals' ? (

            <SavingsGoals
              goals={savingsGoals}
              setGoals={setSavingsGoals}
              expenses={expenses}
              expenseCategories={[...DEFAULT_CATEGORIES, ...customCategories]}
              onAddExpense={(newExpense) =>
                setExpenses(prev => [...prev, newExpense])
              }
              onUpdateExpense={(expenseId, changes) =>
                setExpenses(prev =>
                  prev.map(e =>
                    e.id === expenseId ? { ...e, ...changes } : e
                  )
                )
              }
            />

          ) : page === 'Budget' ? (

            <Budget
              budget={budget}
              setBudget={setBudget}
              expenses={expenses}
              categories={[...DEFAULT_CATEGORIES, ...customCategories]}
            />

          ) : page === 'Income' ? (

            <Income
              incomes={incomes}
              setIncomes={setIncomes}
              expenses={expenses}
              userType={accountTitle}
              accountType={accountType}
              incomeSources={view.incomeSources}
            />

          ) : (

            /* Other Pages */
            <section className="expense-section">
              <h2>{page}</h2>

              <p>
                This section is coming soon. We are building
                your money management tools!
              </p>
            </section>

          )}

        </div>

      </main>

    </div>
  );
}

export default App;