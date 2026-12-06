import React, { useState } from 'react';
import { ACCOUNT_TYPES } from '../../utils/accountTypes';

const MENU_ITEMS = [
  { name: 'Dashboard', icon: '▦' },
  { name: 'Income', icon: '↗' },
  { name: 'Expenses', icon: '↘' },
  { name: 'Budget', icon: '◈' },
  { name: 'Analytics', icon: '▥' },
  { name: 'Savings Goals', icon: '◎' },
  { name: 'Borrow & Lend', icon: '⇄' },
  { name: 'Documents', icon: '▤' },
  { name: 'Reminders', icon: '◷' },
  { name: 'Backup', icon: '⇪' },
];

// Works on both dark and light sidebars
const smallButton = {
  background: 'transparent',
  border: '1px solid rgba(128,128,128,0.55)',
  color: 'inherit',
  borderRadius: '8px',
  padding: '6px 10px',
  fontSize: '12px',
  cursor: 'pointer',
};

// Order of the pages in the sidebar (only the allowed pages are shown)
const MENU_ORDER = [
  'Dashboard',
  'Income',
  'Expenses',
  'Budget',
  'Borrow & Lend',
  'Savings Goals',
  'Documents',
  'Reminders',
  'Analytics',
  'Backup',
];


function Sidebar({
  activePage,
  setActivePage,
  userType,
  accountType,
  allowedPages,
  onSwitchType = () => {},
  onOpenAccount = () => {},
  onLogout = () => {},
}) {
  const [showSwitch, setShowSwitch] = useState(false);

  // Only the pages allowed for this account type are shown (data is never deleted)
  const unsortedItems = Array.isArray(allowedPages)
    ? MENU_ITEMS.filter((item) => allowedPages.includes(item.name))
    : MENU_ITEMS;

  // Show the pages in our order (this does not change which pages are allowed)
  const menuItems = [...unsortedItems].sort(
    (a, b) => MENU_ORDER.indexOf(a.name) - MENU_ORDER.indexOf(b.name)
  );

  const currentType =
    accountType ||
    (ACCOUNT_TYPES.find((type) => type.title === userType) || {}).key;

  const handleSelect = (key) => {
    setShowSwitch(false);

    if (key !== currentType) onSwitchType(key);
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <span className="brand-icon">M</span>
        <span>MyMoney<span className="brand-highlight">.</span></span>
      </div>

      <div className="sidebar-profile">
        <div className="profile-avatar">
          {userType === 'Student' ? '🎓' :
           userType === 'Working Individual' ? '💼' : '📊'}
        </div>

        <div>
          <p className="profile-name">{userType}</p>
          <p className="profile-label">Personal Account</p>
        </div>
      </div>

      {/* Switch account type */}
      <div style={{ margin: '0 0 14px' }}>
        <button
          type="button"
          style={{ ...smallButton, width: '100%' }}
          onClick={() => setShowSwitch((value) => !value)}
        >
          ⇄ Switch account type
        </button>

        {showSwitch && (
          <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
            {ACCOUNT_TYPES.map((type) => (
              <button
                key={type.key}
                type="button"
                onClick={() => handleSelect(type.key)}
                style={{
                  ...smallButton,
                  textAlign: 'left',
                  fontWeight: type.key === currentType ? 700 : 400,
                  borderColor:
                    type.key === currentType
                      ? 'currentColor'
                      : 'rgba(128,128,128,0.55)',
                }}
              >
                {type.icon} {type.title}
                {type.key === currentType ? ' ✓' : ''}
              </button>
            ))}

            <small style={{ opacity: 0.7, fontSize: '11px' }}>
              Your data stays safe when you switch.
            </small>
          </div>
        )}
      </div>

      <p className="sidebar-heading">MAIN MENU</p>

      <nav className="sidebar-menu">
        {menuItems.map((item) => (
          <button
            key={item.name}
            className={`sidebar-link ${
              activePage === item.name ? 'active' : ''
            }`}
            onClick={() => setActivePage(item.name)}
          >
            <span className="menu-icon">{item.icon}</span>
            <span>{item.name}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <button
          type="button"
          style={{ ...smallButton, width: '100%', marginBottom: '10px' }}
          onClick={onOpenAccount}
        >
          Account
        </button>

        <button
          type="button"
          style={{ ...smallButton, width: '100%', marginBottom: '10px' }}
          onClick={onLogout}
        >
          Logout
        </button>

        <p>Manage your money smarter.</p>
        <span>MyMoney Manager © 2026</span>
      </div>
    </aside>
  );
}

export default Sidebar;