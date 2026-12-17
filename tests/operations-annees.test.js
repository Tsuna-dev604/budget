// Page Opérations : « Toutes les années » totalise les opérations depuis la première, sans onglets de mois.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

function appAvecDom() {
  const app = chargerApp('2026-12-17');
  // Éléments stables par id : la valeur choisie dans un select survit d'un appel à l'autre.
  app.run(`(() => { const els = new Map(), creer = document.createElement;
    document.getElementById = id => { if (!els.has(id)) els.set(id, creer()); return els.get(id); }; })()`);
  // Graphiques hors sujet ici (Chart.js n'est pas chargé dans les tests).
  app.run(`['filterBudgetType','filterBudgetCompte','filterBudgetCateg'].forEach(id => { document.getElementById(id).value = 'all'; });`);
  app.run(`renderEvolutionCategories = renderRevDep12 = renderAnomaliesWidget = () => {};`);
  app.setState({ budget: [
    { id: 'a', date: '2024-03-10', type: 'revenu', label: 'Salaire', montant: 1000, categ: 'Salaire' },
    { id: 'b', date: '2025-06-02', type: 'depense', label: 'Loyer', montant: 400, categ: 'Logement' },
    { id: 'c', date: '2026-11-05', type: 'revenu', label: 'Salaire', montant: 1500, categ: 'Salaire' },
    { id: 'd', date: '2026-11-20', type: 'depense', label: 'Courses', montant: 250, categ: 'Alimentation' },
  ] });
  return app;
}

test('toutes les années : revenus, dépenses et solde cumulés depuis la première opération', () => {
  const app = appAvecDom();
  app.run(`document.getElementById('filterBudgetYear').value = 'all'; currentBudgetMonth = '11'; renderBudgetTable();`);
  assert.equal(app.run(`currentBudgetMonth`), 'all');
  assert.equal(app.run(`document.getElementById('bRevenu').textContent`), app.run('fmt(2500)'));
  assert.equal(app.run(`document.getElementById('bDepense').textContent`), app.run('fmt(650)'));
  assert.equal(app.run(`document.getElementById('bSolde').textContent`), app.run('fmt(1850)'));
  assert.match(app.run(`document.getElementById('budgetMonthLabel').textContent`), /Depuis le début \(2024 – 2026\)/);
  assert.equal(app.run(`prefixePeriodeBudget()`), '');
});

test('une année précise reste filtrée sur cette année', () => {
  const app = appAvecDom();
  app.run(`document.getElementById('filterBudgetYear').value = '2026'; renderBudgetTable();`);
  assert.equal(app.run(`document.getElementById('bRevenu').textContent`), app.run('fmt(1500)'));
  assert.equal(app.run(`prefixePeriodeBudget()`), '2026');
});
