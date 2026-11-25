function BalanceCards({
  totalMoneyReceived,
  currentSavings,
  availableBalance,
  totalExpenses,
}) {
  return (
    <div className="balance-grid">
      <div className="balance-card money-card">
        <span>💵</span>
        <p>Money Received</p>
        <h2>₹{totalMoneyReceived}</h2>
      </div>

      <div className="balance-card savings-card">
        <span>💚</span>
        <p>Savings</p>
        <h2>₹{currentSavings}</h2>
      </div>

      <div className="balance-card available-card">
        <span>💰</span>
        <p>Available Balance</p>
        <h2>₹{availableBalance}</h2>
      </div>

      <div className="balance-card expense-card">
        <span>💸</span>
        <p>Total Expenses</p>
        <h2>₹{totalExpenses}</h2>
      </div>
    </div>
  )
}

export default BalanceCards