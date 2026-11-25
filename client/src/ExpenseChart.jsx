
import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';

function ExpenseChart({ expenses }) {
  const categoryTotals = expenses.reduce((acc, expense) => {
    acc[expense.category] =
      (acc[expense.category] || 0) + expense.amount;

    return acc;
  }, {});

  const chartData = Object.entries(categoryTotals).map(
    ([category, amount]) => ({
      category,
      amount
    })
  );

  const total = chartData.reduce(
    (sum, item) => sum + item.amount,
    0
  );

  const COLORS = [
    '#7666DF',
    '#39BFA3',
    '#F5B544',
    '#F17C78',
    '#4C9BE8',
    '#B17BEA',
    '#E58AB4',
    '#7B91A8'
  ];

  const formatAmount = (value) =>
    `₹${Number(value).toLocaleString('en-IN')}`;

  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      return (
        <div className="chart-tooltip">
          <strong>{payload[0].payload.category}</strong>
          <p>{formatAmount(payload[0].value)}</p>
        </div>
      );
    }
    return null;
  };

  if (expenses.length === 0) {
    return (
      <div className="chart-empty">
        <span>📊</span>
        <h3>No analytics available yet</h3>
        <p>Add your first expense to see your spending insights.</p>
      </div>
    );
  }

  return (
    <div className="analytics-section">

      <div className="analytics-heading">
        <div>
          <h2>Spending Analytics</h2>
          <p>Understand where your money goes.</p>
        </div>
        <span className="analytics-icon">📈</span>
      </div>

      <div className="chart-grid">

        {/* Bar Chart */}
        <div className="chart-card">
          <div className="chart-card-heading">
            <div>
              <h3>Category Breakdown</h3>
              <p>Expense comparison by category</p>
            </div>
          </div>

          <ResponsiveContainer width="100%" height={280}>
            <BarChart
              data={chartData}
              margin={{ top: 15, right: 10, left: 0, bottom: 5 }}
            >
              <XAxis
                dataKey="category"
                tick={{ fontSize: 11, fill: '#7D8497' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#7D8497' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<CustomTooltip />} />
              <Bar
                dataKey="amount"
                fill="#7666DF"
                radius={[7, 7, 0, 0]}
                maxBarSize={48}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Pie Chart */}
        <div className="chart-card">
          <div className="chart-card-heading">
            <div>
              <h3>Spending Distribution</h3>
              <p>Category-wise expense share</p>
            </div>
          </div>

          <div className="pie-chart-container">
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="amount"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  innerRadius={65}
                  outerRadius={95}
                  paddingAngle={4}
                  stroke="none"
                >
                  {chartData.map((entry, index) => (
                    <Cell
                      key={entry.category}
                      fill={COLORS[index % COLORS.length]}
                    />
                  ))}
                </Pie>

                <Tooltip content={<CustomTooltip />} />

                <Legend
                  verticalAlign="bottom"
                  height={45}
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: '11px' }}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="pie-center">
              <span>Total Spent</span>
              <strong>{formatAmount(total)}</strong>
            </div>
          </div>
        </div>

      </div>

      {/* Category Progress */}
      <div className="category-breakdown-card">
        <h3>Category-wise Spending</h3>
        <p>See how much you spend in each category.</p>

        {chartData.map((item, index) => {
          const percentage = total > 0
            ? (item.amount / total) * 100
            : 0;

          return (
            <div className="category-progress" key={item.category}>
              <div className="category-progress-info">
                <span>
                  <i
                    style={{
                      background: COLORS[index % COLORS.length]
                    }}
                  />
                  {item.category}
                </span>

                <strong>{formatAmount(item.amount)}</strong>
              </div>

              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${percentage}%`,
                    background: COLORS[index % COLORS.length]
                  }}
                />
              </div>

              <small>{percentage.toFixed(1)}% of total expenses</small>
            </div>
          );
        })}
      </div>

    </div>
  );
}

export default ExpenseChart;
