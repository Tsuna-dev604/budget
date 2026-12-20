const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness');

const app = chargerApp('2026-12-20');
const run = code => app.run(code);
const sug = (label, detail, type) => JSON.parse(run(`JSON.stringify(categSuggeree(${JSON.stringify(label)}, ${JSON.stringify(detail)}, ${JSON.stringify(type)}, categIndexHistorique()))`));

test('dictionnaire : enseignes courantes, mots entiers, cas particuliers avant le général', () => {
  app.setState({ budget: [], reglesCateg: [] });
  assert.deepEqual(sug('CB CARREFOUR MARKET 12/12', '', 'depense'), { categ: 'Alimentation', source: 'dico' });
  assert.deepEqual(sug('CB CARREFOUR STATION 12/12', '', 'depense'), { categ: 'Carburant', source: 'dico' });
  assert.deepEqual(sug('PRELEVEMENT EUROPE', 'PRELEVEMENT EUROPEEN 780 DE: SFR ID: FR44 MOTIF: x', 'depense'), { categ: 'Abonnement', source: 'dico' });
  assert.deepEqual(sug('CB INTERMARCHE SUPER', '', 'depense').categ, 'Alimentation');
  assert.equal(sug('CB BARBECUE SHOP', '', 'depense').categ, 'Autre'); // « bar » n'est pas un mot entier ici
  assert.equal(sug('CB AMAZON PAYMENTS', '', 'depense').categ, 'Autre'); // trop vague : laissé en Autre
  assert.equal(sug('VIR SEPA CPAM RENNES', '', 'revenu').categ, 'Remboursement');
  assert.deepEqual(sug('PRLV SEPA DGFIP IMPOT', '', 'depense'), { categ: 'Impôts', source: 'dico' });
  // Catégorie absente chez l'utilisateur (listes personnalisées) : pas de suggestion
  run(`ensureCategState().depense = ensureCategState().depense.filter(c=>c.nom!=='Impôts'); applyCategories()`);
  assert.equal(sug('PRLV SEPA DGFIP IMPOT', '', 'depense').categ, 'Autre');
});

test('habitudes puis règles : priorité règle > habitude > dictionnaire', () => {
  app.setState({ budget: [
    { id: 'a', label: 'CB CARREFOUR CITY 01/12', categ: 'Shopping', type: 'depense', montant: 5, date: '2026-12-01' },
    { id: 'b', label: 'CB CARREFOUR CITY 05/12', categ: 'Shopping', type: 'depense', montant: 5, date: '2026-12-05' },
    { id: 'c', label: 'CB CARREFOUR CITY 06/12', categ: 'Alimentation', type: 'depense', montant: 5, date: '2026-12-06' },
    { id: 'd', label: 'CB BOULANGERIE DUPONT 06/12', categ: 'Autre', type: 'depense', montant: 2, date: '2026-12-06' },
    { id: 'e', label: 'CB CHEZ MARCEL 06/12', categ: 'Restaurant', type: 'depense', montant: 20, date: '2026-12-06' },
  ], reglesCateg: [] });
  assert.deepEqual(sug('CB CARREFOUR CITY 14/12', '', 'depense'), { categ: 'Shopping', source: 'habitude' }); // 2 sur 3 ≥ 60 %
  assert.deepEqual(sug('CB CHEZ MARCEL 14/12', '', 'depense'), { categ: 'Restaurant', source: 'habitude' });
  assert.deepEqual(sug('CB BOULANGERIE DUPONT 14/12', '', 'depense'), { categ: 'Alimentation', source: 'dico' }); // « Autre » n'apprend rien
  run(`state.reglesCateg = [{id:'r', motif:'carrefour', type:'depense', categ:'Alimentation'}]`);
  assert.deepEqual(sug('CB CARREFOUR CITY 14/12', '', 'depense'), { categ: 'Alimentation', source: 'regle' });
});
