export interface StemTemplate {
  id: string;
  name: string;
  description: string;
  fileName: string;
  content: string;
}

export const STEM_TEMPLATES: StemTemplate[] = [
  {
    id: "math-notes",
    name: "Math & Theorem Notes",
    description: "amsmath, amsthm, mathtools with Theorem/Proof environments.",
    fileName: "math-notes.tex",
    content: `\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb,amsthm,mathtools}

\\newtheorem{theorem}{Theorem}[section]
\\newtheorem{lemma}[theorem]{Lemma}
\\theoremstyle{definition}
\\newtheorem{definition}[theorem]{Definition}

\\title{Calculus & Analysis Notes}
\\author{DiskLeaf Author}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Fundamental Theorems}
\\begin{theorem}[Gaussian Integral]
The improper integral of the Gaussian function over the real line is:
\\[
  \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}.
\\]
\\end{theorem}

\\begin{proof}
Consider $I = \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx$, then convert $I^2$ to polar coordinates.
\\end{proof}

\\end{document}
`,
  },
  {
    id: "physics-lab",
    name: "Physics Lab Report",
    description: "physics, braket, siunitx, and amsmath for lab reports.",
    fileName: "physics-lab.tex",
    content: `\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{physics}
\\usepackage{siunitx}

\\title{Quantum & Mechanics Lab Report}
\\author{DiskLeaf Lab}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Experimental Setup}
We measured gravitational acceleration $g = \\qty{9.81}{\\meter\\per\\second\\squared}$ using a simple pendulum.

\\section{Theoretical Model}
For a quantum state $\\ket{\\psi}$, the time-dependent Schr\\"odinger equation is:
\\[
  i\\hbar \\pdv{\\psi}{t} = \\hat{H}\\ket{\\psi}
\\]

\\end{document}
`,
  },
  {
    id: "chemistry-paper",
    name: "Chemistry Paper",
    description: "mhchem (v4) and siunitx for reactions, equilibria, and stoichiometry.",
    fileName: "chemistry-paper.tex",
    content: `\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath}
\\usepackage[version=4]{mhchem}
\\usepackage{siunitx}

\\title{Reaction Kinetics & Stoichiometry}
\\author{DiskLeaf Chemistry}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Acid-Base Equilibrium}
Acetic acid dissociates in aqueous solution according to:
\\[
  \\ce{CH3COOH(aq) + H2O(l) <=> CH3COO-(aq) + H3O+(aq)}
\\]

\\section{Combustion Analysis}
Complete combustion of methane at \\qty{298}{\\kelvin}:
\\[
  \\ce{CH4(g) + 2O2(g) -> CO2(g) + 2H2O(l)}
\\]

\\end{document}
`,
  },
  {
    id: "ieee-article",
    name: "Technical Article",
    description: "Clean two-section technical paper with abstract and equations.",
    fileName: "article.tex",
    content: `\\documentclass[10pt,twocolumn]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}

\\title{Local-First Scientific Authoring}
\\author{DiskLeaf Research}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
We present a local-first workflow for authoring and compiling STEM documents without cloud dependencies.
\\end{abstract}

\\section{Introduction}
All source files reside directly on the user's local filesystem.

\\section{Results}
Inline equations such as $E = mc^2$ preview instantaneously while compiling natively.

\\end{document}
`,
  },
];
