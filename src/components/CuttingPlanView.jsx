import { Link } from 'react-router-dom';
import { MODULE } from '../config/erpRoles';
import { erpTabPath, CUTTING_TABS } from '../config/erpMenu';

const BOOK_TABS = CUTTING_TABS.map((tab) => ({
  ...tab,
  to: erpTabPath(MODULE.PRODUCTION_CUTTING, tab),
}));

export default function CuttingPlanView({ item }) {
  return (
    <div className="cutting-plan-page">
      <section className="cutting-plan-book-links" aria-label="Cutting Management navigation">
        <div className="cutting-plan-book-intro">
          <h2 className="cutting-plan-book-title">{item.icon} Cutting Management</h2>
          <p className="cutting-plan-book-sub">
            Enter process-wise daily production, review the generated paper-style report,
            and open submitted targets for the next cutting shift.
          </p>
        </div>
        <div className="cutting-plan-book-actions">
          {BOOK_TABS.map((tab) => (
            <Link
              key={tab.key}
              to={tab.to}
              className="btn btn-outline cutting-plan-book-link"
              title={tab.description || tab.label}
            >
              <span aria-hidden="true">{tab.icon}</span> {tab.label}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
