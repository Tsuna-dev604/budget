# Budget & Patrimoine

Application web de suivi de budget et de patrimoine personnel : dépenses et revenus, comptes, épargne, immobilier, PEA/CTO, simulations et objectifs. Elle vise la **lisibilité des données** plutôt que la multiplication des fonctionnalités : pas de scores arbitraires, chaque écran sert à comprendre, suivre ou simuler une situation financière.

Tout le code est en HTML, CSS et JavaScript, sans étape de build ni framework. Les données de chaque utilisateur sont stockées dans Supabase.

## Fonctionnalités

| Page | Contenu |
|---|---|
| **Synthèse** | Patrimoine net ou brut (bouton Net / Brut), dettes, évolution dans le temps, « Où va mon argent ? » (mois, trimestre, année), paiements récurrents des 30 prochains jours |
| **Budget** | Plan mensuel par groupes et lignes (une ou plusieurs catégories par ligne) : alloué, activité, disponible, report d'un mois sur l'autre au choix (aucun, excédent, excédent et dépassement), revenus attendus et reste à attribuer (épargne automatique et versements programmés d'assurance-vie réservés), lignes rattachées à une personne du foyer, contrôles de cohérence, alloué vs dépensé sur 6 mois, note du mois |
| **Opérations** | Revenus, dépenses et virements (tableau à hauteur limitée), période (une année, un mois ou toutes les années pour le cumul depuis le début), recherche et filtres (compte, catégorie, type), flux d'argent (diagramme de Sankey), revenus / dépenses / taux d'épargne sur 12 mois, récapitulatifs par période, évolution des dépenses par catégorie, modification groupée (catégorie, compte, suppression), import CSV avec catégorisation automatique |
| **Comptes** | Comptes bancaires et soldes à ce jour, virements entre comptes, solde prévu à 30 / 60 / 90 jours avec alerte de découvert, échéancier des 30 / 60 prochains jours, épargne automatique, mois de dépenses couverts (livrets « hors argent disponible » exclus), rapprochement bancaire, historique des soldes |
| **Patrimoine** | Actifs (livrets, assurance-vie, PEL, crypto…), passifs, plafonds des enveloppes (Livret A, LDDS, LEP, Livret Jeune, PEL, CEL, PEA, PEA-PME), contrôle de cohérence (identité comptable, doublons probables, argent crédité sans débit), allocation, variation mensuelle |
| **Investissements** | PEA / PEA-PME / CTO : positions, achats, ventes (prix moyen pondéré, plus-value réalisée) et dividendes, capital investi vs valeur dans le temps, performance réelle (TRI et rendement pondéré par le temps), rééquilibrage selon une allocation cible, conversion des devises (taux BCE), fiscalité estimée, cours en ligne, frais et gain net (cascade du gain brut au net en poche, seuil de rentabilité par ligne, cap des 5 ans du PEA), carte de l'exposition géographique |
| **Investissements › Assurance-vie** | Contrats et supports (fonds euros, unités de compte : actions, obligations, immobilier, monétaire…), versements, rachats, arbitrages, intérêts et frais, versements programmés chaque mois ; valeur, plus-value, TRI, répartition par classe d'actifs, date des 8 ans et impôt estimé en cas de rachat |
| **Crédits** | Prélèvement automatique de la mensualité, assurance emprunteur séparée, avancement du remboursement (barre, fin estimée, intérêts restants, graphique annuel) |
| **Famille** | Membres du foyer (conjoint, enfants) et titulaire de chaque compte, livret, placement, bien et dette ; patrimoine, revenus et dépenses par personne ; épargne des enfants face aux plafonds ; virements entre membres ; compte joint « commun » compté à 100 % ; filtre des opérations par personne ; évolution du patrimoine de chacun ; échéancier du foyer ; argent de poche des enfants |
| **Immobilier** | Biens, crédits, loyers, locataires, charges |
| **Simulations** | Projections et scénarios, sans jamais modifier vos données réelles |
| **Objectifs** | Deux façons de viser un montant. *Mettre de côté* (projets) : argent réservé sur un compte courant pour un achat à venir (cadeau, voyage, apport…), montant réservé, mise de côté mensuelle, rythme nécessaire jusqu'à l'échéance, solde réellement libre par compte, réalisation avec création de la dépense. *Suivre un montant* : progression d'un compte, d'un livret, du PEA / CTO ou du patrimoine net vers une cible, et effort mensuel nécessaire |
| **Compte joint** | Clé de répartition (50 / 50, prorata des revenus, prorata du reste à vivre, pourcentage), contributions de chacun, dépenses communes, montant à régulariser, détail par mois, avances et remboursements entre vous |
| **Paramètres** | Rubriques : Apparence (6 thèmes de couleur + 3 thèmes graphiques Éditorial, Néon, Imaginaire, couleur d'accent), Compte, Catégories (ajout, renommage, couleur, ordre, suppression avec réaffectation), Opérations récurrentes, Import / Export (JSON, versions en ligne, copies de secours locales), Bandeau latéral (pages affichées et ordre), Cours en ligne, Devises, Tutoriel et FAQ, Notes de mise à jour |

Points notables :

- **Opérations récurrentes** : plusieurs salaires, virements ou dépenses fixes, chacun ajouté au Budget le jour choisi du mois (1 à 31, les jours 29-31 tombent le dernier jour des mois courts), jamais en avance. Les mois manqués sont rattrapés à l'ouverture, la prochaine échéance est affichée, et le bouton « Appliquer les échéances » force la synchronisation.
- **Crédits** : le capital restant dû diminue chaque mois (mensualité moins intérêts) au jour de prélèvement. Avec un compte de prélèvement, la mensualité et l'assurance emprunteur (saisie à part) sont débitées automatiquement dans le Budget (opération liée au crédit) ; la fiche du crédit montre l'avancement (capital remboursé, fin estimée, intérêts restants, graphique annuel). Un bien immobilier avec crédit est rattaché à un passif unique, donc la dette n'est comptée qu'une fois dans le patrimoine net.
- **Épargne automatique** (page Liquidités) : un virement mensuel programmé d'un compte vers un livret, un PEL ou une assurance-vie. Au jour choisi, le compte est débité et le livret crédité. L'opération est enregistrée dans le Budget comme un **virement** (badge « Épargne ») : ni dépense ni revenu, elle ne fausse ni les dépenses, ni le taux d'épargne, et le patrimoine net ne change pas. Supprimer un virement du Budget propose d'annuler aussi son effet sur le livret. Sans compte source, le livret est crédité sans débit (le patrimoine net augmente alors d'autant).
- **Objectifs › Mettre de côté** (projets) : l'argent reste sur le compte courant, rien n'est viré. Un projet réserve une part du solde : une mise de côté mensuelle (calculée mois par mois, du mois de début au mois en cours, jamais en avance, jusqu'à la cible ou l'échéance ; changer la mensualité ne vaut qu'à partir du mois en cours, les mois passés gardent l'ancienne, et un retrait n'est jamais effacé : les mois suivants complètent à nouveau jusqu'à la cible) et des ajouts ou retraits ponctuels. La page Objectifs et la carte de chaque compte montrent le solde **libre** (solde − réservé) et signalent un compte dont les réservations dépassent le solde. « Réaliser » archive le projet et peut ajouter l'achat comme dépense ordinaire du compte ; « remettre en cours » propose de supprimer cette dépense.
- **Compte joint** (js/joint.js) : un compte courant déclaré joint porte le prénom de l'autre personne et une clé de répartition, calculée dans la fenêtre « Clé de répartition » (parts égales, prorata des revenus avec reprise de vos revenus moyens, prorata du reste à vivre, ou pourcentage) avec les virements mensuels qui en découlent.
  - *Contributions* : vos virements vers le joint (moins les retraits vers vos comptes), les dépenses de vos comptes marquées « commune », et pour l'autre ses versements sur le joint (revenu du joint « versé par » lui ou elle ; un « Virement reçu » l'est par défaut) et les dépenses communes payées de sa poche (« avances », saisies sur la page).
  - *À régulariser* = vos contributions − votre part × total des contributions. Positif : l'autre vous doit ce montant ; négatif : vous le lui devez. Le versement sur le joint qui rétablit la proportion est aussi proposé. Un remboursement entre vous se saisit dans Opérations (« Remboursement versé à / reçu de ») ou sur la page s'il ne passe pas par vos comptes.
  - *Budget et patrimoine* : seule votre part des dépenses et revenus communs (et des avances de l'autre) compte dans le budget, les versements de l'autre ne sont pas vos revenus, un remboursement entre vous n'est ni un revenu ni une dépense, et seule votre part du solde entre dans le patrimoine net. Le solde affiché sur la carte du compte reste le solde bancaire complet.
- **PEA / CTO à deux niveaux** : une ligne par titre (quantité, PRU moyen, rendement), qui se déplie pour détailler les achats à prix et dates différents.
- **Import CSV** de relevés bancaires : colonne « Détail » facultative (motif, créancier), format de date détecté (JJ/MM ou MM/JJ), aperçu obligatoire, règle créée depuis une ligne de l'aperçu, détection des doublons (y compris les virements déjà enregistrés : même compte, sens et montant, à 5 jours près), catégorisation automatique (vos règles, puis vos habitudes par commerçant, puis un dictionnaire d'enseignes françaises, tout en local), annulation du dernier import. Le fichier est lu localement dans le navigateur.
- **Rapprochement bancaire** (page Comptes) : saisissez le solde affiché par la banque à une date ; l'écart avec le solde calculé est affiché sur la carte du compte et dans Patrimoine › Cohérence. « Corriger » ajoute une opération d'ajustement datée du relevé (à n'utiliser qu'après avoir cherché l'opération manquante).
- **Remboursements** : un revenu peut être rattaché à la catégorie de dépense qu'il rembourse (santé, article retourné…). Le compte est crédité, mais le montant vient en moins de cette dépense dans les récapitulatifs, le budget mensuel, le flux d'argent et le taux d'épargne, au lieu de gonfler les revenus.
- **Virements entre tous les comptes** (ponctuels ou récurrents) : comptes courants, livrets et autres actifs d'épargne (PEL, assurance-vie…), espèces des PEA / CTO. La poche de départ est débitée, celle d'arrivée créditée ; ni revenu ni dépense, le patrimoine net ne change pas. La valeur d'un livret change le jour du virement (un virement daté dans le futur s'applique ce jour-là) ; supprimer ou modifier le virement défait son effet. Un apport sur un PEA compte dans ses versements (plafond). Bouton « Virement » sur la page Opérations, sur chaque livret (Patrimoine) et sur chaque compte-titres (Investissements).
- **Disposition personnalisable sur chaque page** : « ✎ Modifier la page » pour déplacer, redimensionner (grille de 12 colonnes) ou retirer les blocs ; « ＋ Ajouter » pour les réafficher. Enregistrée dans `settings.layouts` (js/layout.js).
- **Assurance-vie** (js/assurance-vie.js, vue « Assurance-vie » de la page Investissements) : un contrat regroupe des supports. Un fonds euros se suit en euros, une unité de compte en parts (montant ÷ valeur liquidative du jour du mouvement), valorisée à la dernière VL connue (saisie, mouvement ou cours en ligne si un ticker est renseigné).
  - *Mouvements* : versement (frais d'entrée, répartition entre supports, débit facultatif d'un compte courant), rachat (crédit facultatif d'un compte courant, montant reçu après impôts), arbitrage (désinvesti = investi + frais), intérêts du fonds euros (avec les prélèvements sociaux retenus), frais de gestion. Aucun support ne peut sortir plus que son encours.
  - *Fiscalité estimée* (versements depuis le 27/09/2017) : part de gains d'un rachat = rachat × gains ÷ valeur du contrat ; avant 8 ans 12,8 % ; après 8 ans abattement annuel (4 600 € ou 9 200 € en couple) puis 7,5 % (12,8 % pour la fraction des primes au-delà de 150 000 €, tous contrats) ; prélèvements sociaux 17,2 %, sauf sur les intérêts des fonds euros qui les ont déjà supportés.
  - *Versements programmés* : un montant chaque mois, réparti entre les supports, débité d'un compte courant au jour choisi ; anticipés dans le solde prévu et réservés dans le budget.
  - *Reprise* : une assurance-vie saisie comme simple actif (Patrimoine) peut être convertie en contrat (fonds euros crédité de sa valeur, actif retiré pour ne pas compter deux fois le même argent).
- **Ventes et dividendes** : une vente ou un dividende peut être crédité sur un compte courant (virement entrant pour une vente, revenu « Dividendes » pour un dividende), l'opération du Budget restant liée au mouvement.
- **Devises** : les positions en USD, GBP, CHF, JPY ou CAD sont converties en euros au taux de référence de la BCE (API publique Frankfurter, une mise à jour par jour), ou à un taux saisi dans Paramètres › Devises. Chaque achat et chaque vente garde le taux du jour de l'opération (pré-rempli avec le taux BCE de la date), ce qui intègre l'effet de change dans le prix de revient et la plus-value.
- **Frais & gain net** (Investissements) : cascade « variation des cours → courtage, change, TTF, frais de vente, droits de garde → dividendes → impôt si vente aujourd'hui → net en poche », pour tout le portefeuille, un compte ou une ligne. Le TER des ETF est affiché à part : déjà prélevé par le fonds, il est compris dans le cours. Droits de garde estimés (taux du compte × prix de revient détenu, prélevés au 31 décembre), déduits de la performance totale et du TRI. Seuil de rentabilité par ligne (cours auquel une vente rembourse tout ce qui a été payé) et coût moyen d'un ordre. PEA : date des 5 ans (depuis la date d'ouverture, ou à défaut le premier achat) et impôt évité en attendant.
- **Exposition géographique** : carte du monde et répartition par pays et par région, sans saisie. La carte se zoome (molette autour du curseur ou boutons + / −, jusqu'à ×8), se déplace par glisser une fois zoomée, et revient à la vue entière par double-clic ou le bouton ⤢ ; cliquer un pays affiche les lignes qui y exposent. ETF : indice suivi reconnu d'après le ticker ou le nom, réparti selon les poids pays publiés (fiches MSCI / STOXX datées, `GEO_INDICES` dans js/inv-geo.js) ; action : pays de sa place de cotation. Une ligne non reconnue est recherchée en ligne (Alpha Vantage, si une clé est configurée) ; le choix peut aussi être forcé ligne par ligne. Les poids des indices sont à rafraîchir de temps en temps à partir des fiches officielles.
- **Performance réelle** : TRI annualisé (flux datés : achats, ventes, dividendes, valeur actuelle), global et par compte ; rendement pondéré par le temps (méthode de Dietz modifiée, chaînée sur les relevés quotidiens de la valeur du portefeuille).
- **Plafonds** : marge restante par enveloppe. Livrets et plans logement comparés sur le solde ; PEA / PEA-PME sur les versements reconstitués à partir des achats (les rachats financés par une vente ou un dividende restés dans le plan ne comptent pas), cumul PEA + PEA-PME limité à 225 000 €. L'enveloppe est détectée d'après le libellé ou choisie dans la fiche de l'actif.
- **Solde prévu** : solde du jour + opérations futures saisies + échéances récurrentes non encore générées + épargne programmée, avec en option les dépenses courantes estimées (moyenne des 3 derniers mois complets). Un découvert prévu à 30 jours apparaît dans Synthèse › Points à surveiller.
- **Budget mensuel** (state.budgetPlan) : un mois sans saisie reprend les montants du dernier mois saisi, si bien qu'une modification vaut pour ce mois et les suivants. Une catégorie de dépense n'appartient qu'à une ligne. Les contrôles signalent un budget supérieur aux revenus attendus, une dépense fixe (récurrente) non couverte par sa ligne et les dépenses hors de toute ligne. L'ancien « budget prévisionnel vs réel » sert à pré-remplir le premier budget.
- **Foyer** (js/foyer.js) : chaque compte, actif, placement et dette a un titulaire (vous, un membre, ou « Commun »). Une ligne du budget peut être rattachée à une personne : elle ne compte que les dépenses de ses comptes, la ligne « foyer » de la même catégorie compte le reste. L'**argent de poche** est un récurrent lié à l'enfant : virement vers son compte s'il est suivi (ses achats sont comptés quand il dépense), sinon dépense « Argent de poche ». L'**échéancier** regroupe les mouvements prévus de tous les comptes (opérations datées, récurrents, épargne, versements d'assurance-vie, mensualités), un virement entre deux comptes suivis tenant sur une ligne.
- **Catégorisation automatique** (js/categ-auto.js) : vos règles d'import, puis la catégorie que vous donnez le plus souvent au même commerçant (au moins 60 % de ses opérations), puis un dictionnaire d'enseignes françaises (catégorie retenue seulement si elle existe chez vous). L'origine est affichée dans l'aperçu ; les commerçants trop vagues restent en « Autre ».
- **Aide** (Paramètres › Tutoriel et FAQ, js/aide.js) : prise en main en six étapes, guide de chaque page et questions fréquentes, avec recherche.
- **Notes de mise à jour** (js/nouveautes.js) : après une mise à jour, une fenêtre « Quoi de neuf ? » résume les changements à la première ouverture du site (une seule fois, quel que soit l'appareil : la dernière note vue est enregistrée dans `settings.nouveautesVues`). Rien ne s'affiche sur un compte vierge ni quand la synchronisation est suspendue. Historique complet dans Paramètres › Notes de mise à jour. **À chaque mise à jour visible, ajouter une entrée en tête de `NOUVEAUTES`.**
- **Cohérence du patrimoine** : les espèces restées sur un compte-titres (ventes et dividendes non crédités sur un compte courant) sont comptées dans le patrimoine ; un achat de titres peut être « payé depuis » un compte courant (débit lié, comme les ventes et les dividendes).
- Menu latéral rétractable, 6 thèmes de couleur, 3 thèmes graphiques (typographie et décors propres) et une couleur d'accent au choix, synchronisés avec le compte.

## Prérequis

- Un navigateur récent.
- Un projet [Supabase](https://supabase.com) (l'offre gratuite suffit) pour la connexion et la sauvegarde.
- Optionnel : une clé gratuite [Alpha Vantage](https://www.alphavantage.co) pour récupérer les cours automatiquement. Sans clé, les cours se saisissent à la main.
  Ticker : `DCAM` ou `DCAM.PAR` (Paris par défaut ; le format Yahoo `DCAM.PA` est converti), `AAPL` pour une ligne en USD. La date affichée est celle de la séance cotée ; « Actualiser tous les cours » ignore les positions soldées et s'arrête dès que le quota (25 appels/jour) est atteint.

## Installation

### 1. Créer la base Supabase

Dans l'éditeur SQL de votre projet, exécutez :

```sql
create table if not exists public.budget_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.budget_data enable row level security;

create policy "Lecture de ses propres données"
  on public.budget_data for select
  using (auth.uid() = user_id);

create policy "Création de ses propres données"
  on public.budget_data for insert
  with check (auth.uid() = user_id);

create policy "Modification de ses propres données"
  on public.budget_data for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
```

Historique des versions (recommandé) : au plus une version toutes les 2 heures, conservée 7 jours, restaurable depuis Paramètres › Import / Export › Versions en ligne.

```sql
create table if not exists public.budget_data_versions (
  user_id uuid references auth.users(id) on delete cascade,
  data jsonb,
  saved_at timestamptz not null default now()
);
create index if not exists budget_data_versions_user on public.budget_data_versions(user_id, saved_at desc);
alter table public.budget_data_versions enable row level security;
create policy "Lecture de ses propres versions"
  on public.budget_data_versions for select using (auth.uid() = user_id);

create or replace function public.keep_budget_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- au plus une version toutes les 2 heures (la sauvegarde automatique part 1,2 s après chaque modification)
  if not exists (select 1 from budget_data_versions
                 where user_id = old.user_id and saved_at > now() - interval '2 hours') then
    insert into budget_data_versions(user_id, data) values (old.user_id, old.data);
  end if;
  delete from budget_data_versions where user_id = old.user_id and saved_at < now() - interval '7 days';
  return new;
end $$;
drop trigger if exists trg_keep_budget_version on public.budget_data;
create trigger trg_keep_budget_version before update on public.budget_data
  for each row execute function public.keep_budget_version();
```

Base déjà installée avec l'ancien réglage (15 minutes, 30 jours) : réexécutez le bloc `create or replace function … end $$;` ci-dessus, puis supprimez une fois pour toutes les versions trop anciennes (définitif) :

```sql
delete from public.budget_data_versions where saved_at < now() - interval '7 days';
```

Chaque utilisateur n'a ainsi accès qu'à sa propre ligne. Si vous aviez déjà créé la table, vérifiez que ces règles (RLS) sont bien actives.

Double authentification (recommandé) : sans elle, un mot de passe volé suffit à lire et modifier toutes les données.

1. Dans Supabase, section *Authentication* : longueur minimale du mot de passe à **12 caractères**, et facteur **TOTP** activé pour la MFA.
2. Dans l'application : *Paramètres › Compte › Double authentification › Activer*, scannez le QR code et saisissez le premier code.
3. Seulement ensuite, exigez-la côté base. Ces règles *restrictive* s'ajoutent aux précédentes : une session ouverte avec le seul mot de passe (`aal1`) ne lit et n'écrit plus rien, même en appelant l'API directement.

```sql
create policy "Double authentification exigée" on public.budget_data
  as restrictive for all to authenticated
  using ((select auth.jwt()->>'aal') = 'aal2')
  with check ((select auth.jwt()->>'aal') = 'aal2');

create policy "Double authentification exigée" on public.budget_data_versions
  as restrictive for select to authenticated
  using ((select auth.jwt()->>'aal') = 'aal2');
```

Pour revenir en arrière (par exemple après avoir perdu le téléphone, depuis le tableau de bord Supabase) : `drop policy "Double authentification exigée" on public.budget_data;` (et de même pour `budget_data_versions`). La fonction du déclencheur des versions (`security definer`) n'est pas concernée.

### 2. Configurer l'application

Ouvrez `js/config.js` et renseignez l'URL du projet et la clé **anon public** (Supabase : *Project Settings → API*).

La clé *anon* est publique par conception : c'est la sécurité par ligne (RLS) qui protège les données, pas le secret de la clé. N'y mettez **jamais** la clé `service_role`.

### 3. Lancer l'application

Servez le dossier avec n'importe quel serveur de fichiers statiques :

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Créez un compte depuis l'écran de connexion. Si Supabase demande une confirmation par e-mail, validez-la avant de vous connecter.

### Déploiement

Le projet est un site statique : publiez la racine du dépôt, sans commande de build.

Préférez **Cloudflare Pages** ou **Netlify** : ils lisent le fichier `_headers` à la racine, qui envoie les en-têtes de sécurité (`frame-ancestors 'none'` contre l'affichage de l'application dans un cadre d'un autre site, HSTS, `nosniff`, `Referrer-Policy`…). GitHub Pages ne permet pas d'ajouter d'en-têtes : l'application y reste protégée par la CSP de `index.html`, mais pas contre l'intégration en cadre. Vérifiez après déploiement avec `curl -I https://votre-site/` que les en-têtes sont bien présents.

## Tests

Les calculs (soldes, échéances, crédits, TRI, import CSV, budget mensuel…) sont testés avec le lanceur intégré à Node (version 18 ou plus), sans dépendance :

```bash
npm test            # ou : node --test tests/*.test.js
```

GitHub Actions lance ces tests à chaque push, sur toutes les branches (`.github/workflows/tests.yml`) : le résultat s'affiche dans l'onglet *Actions* et à côté de chaque commit.

`tests/harness.js` charge les scripts de `index.html` dans un contexte Node avec un DOM factice et une date du jour figée.

## Structure

```
index.html            Page unique : structure, modales
_headers              En-têtes HTTP de sécurité (Cloudflare Pages, Netlify)
css/style.css         Styles, thèmes clair et sombre
css/themes.css        Thèmes graphiques (Éditorial, Néon, Imaginaire) : polices et décors
vendor/               Chart.js et supabase-js hébergés localement (versions figées, voir vendor/README.md)
js/
  config.js           Connexion Supabase (seul fichier à adapter)
  state.js            Structure des données et état par défaut
  utils.js            Formats, dates, échappement HTML
  actions.js          Actions des boutons (data-onclick…) sans script en ligne, pour la CSP
  auth.js             Connexion et synchronisation cloud
  double-auth.js      Double authentification (TOTP)
  mot-de-passe.js     Changement du mot de passe (Paramètres › Compte)
  theme-early.js      Thème appliqué avant le premier affichage
  render.js           Affichage global et synchronisation des échéances
  budget.js           Budget et évolution des dépenses
  salaire.js          Opérations récurrentes
  epargne.js          Épargne automatique (virements compte → livret)
  comptes.js          Comptes et soldes, remboursements (vueAnalyse)
  compte-detail.js    Détail d'un compte ou d'un livret (clic dans le bandeau latéral)
  liquidites.js       Liquidités, mois de dépenses couverts
  sidebar-accounts.js Comptes et placements dans le bandeau latéral
  synthese.js         Page Synthèse (patrimoine net / brut, points à surveiller)
  rapprochement.js    Rapprochement bancaire (solde constaté vs calculé)
  actifs.js           Actifs
  passifs.js          Passifs
  patrimoine*.js      Patrimoine net, allocation, détail
  immobilier.js       Biens, crédits, loyers
  pea.js              PEA / CTO : positions et achats
  inv-frais.js        Frais, gain net et seuil de rentabilité
  inv-geo.js          Exposition géographique (indices, carte)
  assurance-vie.js    Assurance-vie : contrats, supports, mouvements, fiscalité au rachat
  devises.js          Taux de change (BCE / saisie manuelle) et conversion en euros
  performance.js      TRI, rendement pondéré par le temps, rééquilibrage
  plafonds.js         Plafonds des enveloppes réglementées
  prevision.js        Solde prévu des comptes et alerte de découvert
  budget-plan.js      Budget mensuel (groupes, lignes, alloué, reports, contrôles)
  flux.js             Flux d'argent (Sankey SVG)
  coherence.js        Contrôle de cohérence du patrimoine
  market-data.js      Cours en ligne (Alpha Vantage)
  simulations.js      Simulations
  objectifs.js        Objectifs › Suivre un montant
  projets.js          Objectifs › Mettre de côté (argent réservé sur un compte courant)
  foyer.js            Foyer : membres, titulaires, page Famille (patrimoine et flux par personne)
  joint.js            Compte joint : clé de répartition, contributions, régularisation
  import-csv.js       Import CSV de relevés
  categ-auto.js       Catégorisation automatique (règles, habitudes, dictionnaire d'enseignes)
  sauvegarde-locale.js Copies de secours quotidiennes dans le navigateur (IndexedDB, 7 jours)
  import-export.js    Export / import JSON avec empreinte SHA-256 et validation du schéma
  demo-data.js        Démonstration sans compte (écran de connexion) : données calculées dans le navigateur, rien en base
  transferts.js       Virements entre comptes courants, livrets et comptes-titres
  recurrents-widget.js Paiements récurrents des 30 prochains jours
  categories.js       Catégories modifiables (Paramètres › Catégories)
  layout.js           Disposition des pages (ordre, taille, visibilité des blocs)
  nav.js, theme.js    Navigation latérale, thèmes et couleur d'accent
  historique.js       Annuler / rétablir, versions enregistrées en ligne
  aide.js             Tutoriel et FAQ (Paramètres › Aide)
  main.js             Initialisation
tests/                Tests des calculs (node --test)
```

Les scripts sont chargés dans l'ordre de `index.html` et partagent un état global (`state`). L'état entier est enregistré dans une seule ligne JSON par utilisateur (`budget_data.data`).

## Données et confidentialité

- Les données sont enregistrées dans votre projet Supabase, sous votre compte.
- **Annuler / rétablir** : Ctrl+Z et Ctrl+Maj+Z (hors champ de saisie), ou le bouton « Annuler » qui apparaît après chaque modification. Les 20 dernières modifications de la session sont annulables.
- **Versions en ligne** : voir la table `budget_data_versions` ci-dessus.
- **Copies de secours locales** : une copie par jour dans le navigateur (IndexedDB), les 7 dernières conservées, restaurables depuis Paramètres › Import / Export. Elles restent sur l'appareil.
- **Export / import JSON** (Paramètres) : pensez à sauvegarder régulièrement.
  - Le fichier exporté est une enveloppe `{app, schemaVersion, exportedAt, counts, checksum, data}` ; `checksum` est l'empreinte SHA-256 de `data` (JSON canonique, clés triées). Une empreinte absente ou différente (fichier modifié à la main) est signalée dans la confirmation, sans bloquer l'import : la validation de la forme des données reste, elle, obligatoire.
  - La clé Alpha Vantage n'est jamais écrite dans l'export ; à l'import, la clé locale est conservée.
  - L'import vérifie la taille (≤ 20 Mo), la version de schéma, la forme des données (types, énumérations, identifiants `[A-Za-z0-9_.-]{1,64}`), demande confirmation avec un récapitulatif, puis **télécharge automatiquement une sauvegarde de l'état actuel** avant de le remplacer. Les clés inconnues sont ignorées.
  - Les anciens exports (JSON brut, sans empreinte) restent importables, avec un avertissement.
- Si un enregistrement échoue (réseau coupé), il est relancé automatiquement (5 s, puis de plus en plus espacé jusqu'à 5 min, et dès le retour du réseau). Un bandeau reste affiché tant que les modifications ne sont pas en ligne, et le navigateur avertit avant de fermer la page.
- Si le chargement cloud échoue, la synchronisation est suspendue pour ne pas écraser vos données par un état vide.
- Plusieurs onglets ou appareils : chaque sauvegarde vérifie que la version en ligne n'a pas changé depuis son chargement (`updated_at`). Un onglet resté ouvert reprend la dernière version quand il revient au premier plan ; en cas de modification simultanée, rien n'est écrasé : la synchronisation est suspendue et l'application propose de recharger ou de télécharger une copie locale.
- L'import CSV est traité **dans le navigateur** : le fichier n'est envoyé à aucun service. Les libellés importés sont nettoyés et échappés à l'affichage.
- **Content-Security-Policy** (balise `<meta>` de `index.html`, et en-tête HTTP via `_headers`) : scripts uniquement depuis des fichiers du site, **aucun script en ligne** (`script-src 'self'`), connexions limitées à votre projet Supabase, à la BCE (Frankfurter) et à Alpha Vantage. Les boutons déclarent leur action par `data-onclick` / `data-onchange` / `data-oninput` / `data-onkeydown`, lus par `js/actions.js` sans `eval` : une injection HTML ne peut pas exécuter de JavaScript. Si vous changez d'URL Supabase dans `js/config.js`, mettez à jour `connect-src` dans `index.html` **et** `_headers` (un test vérifie qu'ils sont identiques).
- **Données en ligne contrôlées** : au chargement, les données venues de Supabase passent la même validation qu'un import de fichier. Si elles sont refusées, rien n'est affiché ni réécrit ; l'application propose de les télécharger, puis de restaurer une version ou d'importer une sauvegarde.
- **Double authentification** (TOTP) : voir l'installation. Le code est demandé avant tout chargement des données.
- Les appels de cours ne transmettent que le symbole du titre et votre clé Alpha Vantage.

## Limites connues

- La valeur passée du portefeuille de titres n'est connue qu'à partir des jours où l'application a été ouverte (pas d'historique de cours rétroactif).
- La mensualité d'un crédit n'est débitée automatiquement que si un compte de prélèvement est renseigné dans sa fiche.
- Les intérêts des livrets ne sont pas capitalisés automatiquement : seul le virement mensuel l'est.
- Les calculs fiscaux sont des **estimations indicatives**, pas un conseil fiscal ou financier.
- L'application est conçue pour un usage personnel, un utilisateur par compte. Pour un compte joint, l'autre personne n'a pas d'accès : ses versements et avances sont saisis par vous.
- Compte joint : les opérations récurrentes et l'import CSV ne marquent pas les dépenses communes ni « versé par » ; un revenu importé sur le joint est attribué à l'autre s'il est en « Virement reçu », sinon compté comme revenu commun.
- Déclarer un compte joint réduit le patrimoine net à votre part dès le prochain relevé : l'historique déjà enregistré n'est pas réécrit.
