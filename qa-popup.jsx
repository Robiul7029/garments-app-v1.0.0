import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import CompactValueCell from './src/components/CompactValueCell';
import MultiSelectDropdown from './src/components/MultiSelectDropdown';
import './src/index.css';

const COLORS = ['24', '42', '72', '44', '48', '32 more'];
const SIZES = ['23', '24', '25', 'XS', 'S', 'M', 'L', 'XL', 'XXL'];

/** The Order List's conditions: a horizontally scrolling table, chips + "+N more". */
function QaOrderList() {
  const [size, setSize] = useState('XS, S, M, L');

  return (
    <div className="app-content" style={{ padding: 24, background: '#0b0f14', minHeight: '100vh' }}>
      <h2 style={{ color: '#e6e9ed' }}>Order List — chip cells</h2>
      <div className="oi-list">
        <div className="table-wrap oi-list-table" style={{ maxHeight: 320, overflow: 'auto' }}>
          <table className="dp-table oi-table">
            <thead>
              <tr>
                <th>Style No</th>
                <th>Color</th>
                <th>Size Range</th>
                <th>Order Date</th>
                <th>Delivery Date</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>STY-1001</td>
                <td><CompactValueCell values={COLORS} tone="color" context="STY-1001" /></td>
                <td>
                  <MultiSelectDropdown
                    id="oi-size_range"
                    value={size}
                    onChange={setSize}
                    options={SIZES}
                    placeholder="Select sizes…"
                    ariaLabel="Size range for this order"
                    searchPlaceholder="Search size…"
                    addLabel="Add a size"
                    optionTone="msd-tone-size"
                    modalMode
                    modalTitle="Size Range"
                    modalSubtitle="STY-1001"
                  />
                </td>
                <td>2026-10-27</td>
                <td>2026-11-03</td>
              </tr>
              <tr>
                <td>STY-1000</td>
                <td><CompactValueCell values={SIZES.slice(0, 6)} tone="size" context="STY-1000" /></td>
                <td>
                  <MultiSelectDropdown
                    id="oi-size_range_2"
                    value="XS, S"
                    onChange={() => {}}
                    options={SIZES}
                    placeholder="Select sizes…"
                    ariaLabel="Size range for this order"
                    searchPlaceholder="Search size…"
                    addLabel="Add a size"
                    optionTone="msd-tone-size"
                  />
                </td>
                <td>2026-10-25</td>
                <td>2026-11-03</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaOrderList />
  </React.StrictMode>,
);
