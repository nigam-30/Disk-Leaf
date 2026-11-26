export type StemDomain = "math" | "physics" | "chemistry";

export interface StemSnippet {
  id: string;
  label: string;
  preview: string;
  snippet: string;
  domain: StemDomain;
}

export const STEM_SNIPPETS: StemSnippet[] = [
  // Mathematics
  {
    id: "math-frac",
    label: "Fraction",
    preview: "\\frac{a}{b}",
    snippet: "\\frac{a}{b}",
    domain: "math",
  },
  {
    id: "math-sum",
    label: "Summation",
    preview: "\\sum_{i=1}^{n}",
    snippet: "\\sum_{i=1}^{n} x_i",
    domain: "math",
  },
  {
    id: "math-int",
    label: "Integral",
    preview: "\\int_a^b f(x)\\,dx",
    snippet: "\\int_{a}^{b} f(x)\\,dx",
    domain: "math",
  },
  {
    id: "math-lim",
    label: "Limit",
    preview: "\\lim_{x \\to \\infty}",
    snippet: "\\lim_{x \\to \\infty} f(x)",
    domain: "math",
  },
  {
    id: "math-matrix",
    label: "2x2 Matrix",
    preview: "\\begin{pmatrix}a & b \\\\ c & d\\end{pmatrix}",
    snippet: "\\begin{pmatrix}\n  a & b \\\\\n  c & d\n\\end{pmatrix}",
    domain: "math",
  },
  {
    id: "math-align",
    label: "Align Block",
    preview: "\\begin{align*}",
    snippet: "\\begin{align*}\n  f(x) &= x^2 + 2x + 1 \\\\\n       &= (x + 1)^2\n\\end{align*}",
    domain: "math",
  },
  {
    id: "math-theorem",
    label: "Theorem",
    preview: "\\begin{theorem}",
    snippet: "\\begin{theorem}[Title]\n  Statement of the theorem.\n\\end{theorem}",
    domain: "math",
  },

  // Physics
  {
    id: "phys-ket",
    label: "Ket |ψ⟩",
    preview: "\\ket{\\psi}",
    snippet: "\\ket{\\psi}",
    domain: "physics",
  },
  {
    id: "phys-bra",
    label: "Bra ⟨φ|",
    preview: "\\bra{\\phi}",
    snippet: "\\bra{\\phi}",
    domain: "physics",
  },
  {
    id: "phys-braket",
    label: "Inner Product",
    preview: "\\braket{\\phi | \\psi}",
    snippet: "\\braket{\\phi | \\psi}",
    domain: "physics",
  },
  {
    id: "phys-dv",
    label: "Derivative",
    preview: "\\dv{f}{t}",
    snippet: "\\dv{f}{t}",
    domain: "physics",
  },
  {
    id: "phys-pdv",
    label: "Partial Derivative",
    preview: "\\pdv{\\psi}{x}",
    snippet: "\\pdv{\\psi}{x}",
    domain: "physics",
  },
  {
    id: "phys-qty",
    label: "SI Quantity",
    preview: "\\qty{9.81}{m/s^2}",
    snippet: "\\qty{9.81}{\\meter\\per\\second\\squared}",
    domain: "physics",
  },
  {
    id: "phys-schrodinger",
    label: "Schrödinger Eq",
    preview: "i\\hbar \\pdv{\\psi}{t} = \\hat{H}\\psi",
    snippet: "\\[\n  i\\hbar \\pdv{\\psi}{t} = \\hat{H}\\ket{\\psi}\n\\]",
    domain: "physics",
  },

  // Chemistry
  {
    id: "chem-rxn",
    label: "Reaction",
    preview: "\\ce{2H2 + O2 -> 2H2O}",
    snippet: "\\ce{2H2 + O2 -> 2H2O}",
    domain: "chemistry",
  },
  {
    id: "chem-eq",
    label: "Equilibrium",
    preview: "\\ce{A + B <=> C + D}",
    snippet: "\\ce{CH3COOH + H2O <=> CH3COO- + H3O+}",
    domain: "chemistry",
  },
  {
    id: "chem-isotope",
    label: "Isotope",
    preview: "\\ce{^{14}_{6}C}",
    snippet: "\\ce{^{14}_{6}C}",
    domain: "chemistry",
  },
  {
    id: "chem-ion",
    label: "Sulfate Ion",
    preview: "\\ce{SO4^{2-}}",
    snippet: "\\ce{SO4^{2-}}",
    domain: "chemistry",
  },
  {
    id: "chem-combustion",
    label: "Combustion",
    preview: "\\ce{CH4 + 2O2 -> CO2 + 2H2O}",
    snippet: "\\[\n  \\ce{CH4(g) + 2O2(g) -> CO2(g) + 2H2O(l)}\n\\]",
    domain: "chemistry",
  },
  {
    id: "chem-fig",
    label: "ChemFig Ring",
    preview: "\\chemfig{*6(-=-=-=)}",
    snippet: "\\chemfig{*6(-=-=-=)}",
    domain: "chemistry",
  },
];
