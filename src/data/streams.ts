import { StreamId, StreamSpec } from "../types/study";

export const STREAMS: Record<StreamId, StreamSpec> = {
  science: {
    id: "science",
    name: "Science & Discovery",
    shortName: "Science",
    badge: "STEM-01",
    image: "/assets/atelier/stream_science.jpg",
    alt: "Fine-line ink caricature of a student observing stars through a brass telescope",
    description:
      "Explore physics derivations, thermodynamic laws, and experimental hypotheses guided by your mentor.",
    voicePrompt:
      '"Explain how entropy increases in an isolated thermodynamic system, and give one everyday example."',
    voiceHint: "Hint: Mention energy dispersal—like ice melting in a warm room.",
    starterTitle: "Thermodynamics & Statistical Entropy Notes",
    starterSummary:
      "Core laws of thermodynamics, reversible vs. irreversible processes, Carnot efficiency, Gibbs free energy, and Boltzmann's statistical definition of entropy.",
    starterTopics: [
      "First Law & Internal Energy",
      "Second Law & Entropy",
      "Boltzmann Microstates",
      "Carnot Heat Engine",
      "Gibbs Free Energy",
      "Spontaneity & Equilibrium",
    ],
    starterText: `# Thermodynamics & Entropy Study Pack

## 1. First Law & Internal Energy
Energy can neither be created nor destroyed; it transforms between heat (Q), work (W), and internal energy (ΔU).
Equation: ΔU = Q - W (when W is work done by the system).
State functions such as U, enthalpy (H), and entropy (S) depend only on the current state, not the path taken. Heat and work are path-dependent quantities.

## 2. Second Law & Macroscopic Entropy
In any spontaneous natural process within an isolated system, total entropy never decreases: ΔS_universe = ΔS_system + ΔS_surroundings >= 0.
Clausius definition for a reversible heat transfer: dS = δQ_rev / T.
Irreversible processes (friction, free gas expansion, unmixed heat conduction between hot and cold bodies) always generate positive entropy and reduce the energy available for useful mechanical work.

## 3. Boltzmann Microstates & Energy Dispersal
Ludwig Boltzmann connected macroscopic entropy to microscopic multiplicity (Ω): S = k_B * ln(Ω), where k_B = 1.380649 × 10^-23 J/K.
Entropy is fundamentally a measure of energy dispersal across accessible quantum microstates. When an ice cube melts in a warm room, thermal energy spreads from concentrated lattice vibrations across billions of translational and rotational states of liquid water and surrounding air molecules.

## 4. Carnot Heat Engine Efficiency
A Carnot cycle operates reversibly between a hot reservoir T_H and cold reservoir T_C using two isothermal and two adiabatic steps.
Maximum theoretical thermal efficiency: η_max = 1 - (T_C / T_H), where temperatures must be expressed in Kelvin.
No real heat engine operating between the same reservoirs can surpass the Carnot efficiency without violating the Second Law.

## 5. Gibbs Free Energy & Chemical Spontaneity
At constant temperature and pressure, spontaneity is governed by Gibbs free energy: ΔG = ΔH - TΔS.
- If ΔG < 0: process is exergonic and spontaneous in the forward direction.
- If ΔG > 0: process is endergonic and non-spontaneous unless coupled to external work.
- If ΔG = 0: system is in thermodynamic equilibrium (ΔG° = -RT ln K).`,
  },
  commerce: {
    id: "commerce",
    name: "Commerce & Strategy",
    shortName: "Commerce",
    badge: "ECON-02",
    image: "/assets/atelier/stream_commerce.jpg",
    alt: "Fine-line ink caricature of a young scholar beside a chess knight and balance scale",
    description:
      "Master microeconomics, competitive pricing payoffs, and strategic equilibrium with chess-inspired clarity.",
    voicePrompt:
      '"How does a Nash equilibrium in a pricing game resemble a classic chess endgame?"',
    voiceHint: "Hint: Focus on why neither player gains by changing strategy alone.",
    starterTitle: "Game Theory, Market Equilibrium & Strategy",
    starterSummary:
      "Strategic payoffs, dominant strategies, Nash equilibrium, Prisoner's Dilemma in duopoly pricing, and capital allocation trade-offs.",
    starterTopics: [
      "Nash Equilibrium",
      "Dominant Strategies",
      "Prisoner's Dilemma",
      "Bertrand & Cournot Competition",
      "Backward Induction",
      "Opportunity Cost & Marginal Utility",
    ],
    starterText: `# Game Theory & Strategic Commerce Notes

## 1. Dominant Strategies & Payoff Matrices
In strategic interactions (oligopolies, auction bidding, contract negotiation), a dominant strategy yields a higher payoff regardless of what rivals choose.
However, rational individual choices can produce collectively suboptimal outcomes when competitive incentives diverge from cooperative stability.

## 2. Nash Equilibrium
Named after John Nash, a Nash Equilibrium is a strategy profile where every player's strategy is a best response to all other players' chosen strategies. No participant can unilaterally deviate to improve their payoff.
In a chess endgame, optimal play mirrors Nash equilibrium: neither player has a single move that improves their guaranteed outcome if the opponent responds optimally.

## 3. Prisoner's Dilemma in Duopoly Pricing
Two competing firms face a choice: Price High (cooperate) or Price Low (undercut).
- Both Price High: $8M profit each.
- One undercuts while the other holds high: $11M for undercutter, $2M for rival.
- Both Price Low: $4M profit each.
Because undercutting dominates regardless of the rival's move, (Price Low, Price Low) becomes the unique static Nash equilibrium—even though mutual restraint yields higher profits. Repeated games and reputation mechanisms help sustain tacit coordination.

## 4. Cournot vs. Bertrand Competition
- Cournot model: firms compete by choosing output quantities simultaneously; equilibrium price remains above marginal cost.
- Bertrand model: firms compete directly on price with homogeneous products; price collapses toward marginal cost (the Bertrand paradox).

## 5. Backward Induction in Sequential Games
When decisions occur sequentially (market entry deterrence, bargaining), players solve from the terminal node backward to identify subgame perfect equilibria, eliminating non-credible threats.`,
  },
  coding: {
    id: "coding",
    name: "Coding & Logic",
    shortName: "Coding",
    badge: "DEV-03",
    image: "/assets/atelier/stream_coding.jpg",
    alt: "Fine-line ink caricature of a student sketching geometric logic nodes",
    description:
      "Trace graph traversals, shortest-path invariants, and algorithmic complexity step by step.",
    voicePrompt:
      '"When would you choose breadth-first search over depth-first search for a graph problem?"',
    voiceHint: "Hint: Think about shortest unweighted paths vs. memory depth.",
    starterTitle: "Graph Algorithms & Complexity Foundations",
    starterSummary:
      "Adjacency representations, Breadth-First Search vs. Depth-First Search invariants, Dijkstra's algorithm, topological sorting, and Big-O space-time trade-offs.",
    starterTopics: [
      "Adjacency Lists vs Matrices",
      "Breadth-First Search (BFS)",
      "Depth-First Search (DFS)",
      "Cycle Detection & Topological Sort",
      "Dijkstra Shortest Path",
      "Time & Space Complexity",
    ],
    starterText: `# Graph Traversal & Algorithmic Logic Notes

## 1. Graph Representations
A graph G = (V, E) consists of vertices V and edges E.
- Adjacency List: O(|V| + |E|) space; ideal for sparse graphs and fast neighbor iteration.
- Adjacency Matrix: O(|V|^2) space; O(1) edge lookup; suits dense graphs.

## 2. Breadth-First Search (BFS)
BFS explores nodes level by level outward from a source vertex using a FIFO queue.
- Time complexity: O(|V| + |E|) with adjacency lists.
- Space complexity: O(|V|) due to the frontier queue and visited set (which can grow wide on branching graphs).
- Key guarantee: On unweighted graphs, the first time BFS visits a vertex, it discovers a minimum-edge shortest path from the source. Ideal for peer-to-peer hops, maze shortest exits, and web crawling by depth.

## 3. Depth-First Search (DFS)
DFS explores as far down a branch as possible before backtracking, using recursion (call stack) or an explicit LIFO stack.
- Time complexity: O(|V| + |E|).
- Space complexity: O(h) where h is maximum recursion depth—often smaller than BFS on deep, narrow trees, though O(|V|) worst-case.
- Key applications: Cycle detection in directed/undirected graphs, topological ordering of DAGs (Directed Acyclic Graphs), connected components, and backtracking solvers.

## 4. Dijkstra's Algorithm
For weighted graphs with strictly non-negative edge weights, Dijkstra's greedy relaxation uses a min-priority queue (binary heap) to find shortest paths in O((|V| + |E|) log |V|).
Negative edge weights violate the greedy finalized-distance invariant and require Bellman-Ford (O(|V||E|)).`,
  },
  humanities: {
    id: "humanities",
    name: "Arts & Humanities",
    shortName: "Humanities",
    badge: "LIT-04",
    image: "/assets/atelier/stream_humanities.jpg",
    alt: "Fine-line ink caricature of a poet-student with a fountain pen and calligraphic swirls",
    description:
      "Refine historical synthesis, print-culture historiography, and rhetorical argumentation.",
    voicePrompt:
      '"How did print culture and calligraphy shape early modern public debate?"',
    voiceHint: "Hint: Compare speed of circulation with visual authority.",
    starterTitle: "Print Culture, Rhetoric & Early Modern Public Sphere",
    starterSummary:
      "Transition from scribal calligraphy to movable type, Habermas's public sphere, pamphlet polemics, visual authority, and primary-source essay synthesis.",
    starterTopics: [
      "Scribal Authority & Calligraphy",
      "Movable Type & Circulation Speed",
      "Pamphlet Culture & Vernacular",
      "The Early Modern Public Sphere",
      "Visual Typography & Persuasion",
      "Historiographical Argumentation",
    ],
    starterText: `# Print Culture & Rhetorical Authority Notes

## 1. Scribal Culture & Calligraphic Legitimacy
Before mechanized printing, manuscript illumination and formal calligraphy signaled institutional permanence, sacred authority, and elite patronage. Because copying was slow and bespoke, errors accumulated silently across generations, yet ornate visual presentation imbued decrees and treatises with ceremonial gravitas.

## 2. Movable Type & Standardization
Gutenberg's movable metal type (c. 1450s) dramatically lowered reproduction cost and multiplied circulation velocity across European and Mediterranean trade routes. Printers preserved the visual dignity of scribal hands—first blackletter, later humanist roman and italic faces—to earn reader trust while enabling standardized editions, errata sheets, and cross-referenced indices.

## 3. Vernacular Pamphlets & Public Debate
By the 16th and 17th centuries, short quarto pamphlets and broadsheets shifted debate from Latin university halls into coffeehouses, Guild workshops, and civic squares. Readers no longer merely received canonized texts; they annotated margins, published rapid rebuttals within weeks, and formed an emergent "public sphere" grounded in critical exchange.

## 4. Analytical Essay Framing
Strong humanities arguments balance material history (paper cost, postal networks, censorship) with close rhetorical reading (tone, audience address, visual layout). Always pair macro-historical claims with concrete primary-source evidence.`,
  },
};

export const STREAM_LIST: StreamSpec[] = [
  STREAMS.science,
  STREAMS.commerce,
  STREAMS.coding,
  STREAMS.humanities,
];
