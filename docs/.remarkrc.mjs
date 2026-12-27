import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import headingIncrement from "remark-lint-heading-increment";
import noDuplicateHeadingsInSection from "remark-lint-no-duplicate-headings-in-section";
import noHeadingPunctuation from "remark-lint-no-heading-punctuation";
import consistent from "remark-preset-lint-consistent";
import recommended from "remark-preset-lint-recommended";
import remarkRetext from "remark-retext";
import retextEnglish from "retext-english";
import indefiniteArticle from "retext-indefinite-article";
import repeatedWords from "retext-repeated-words";
import { unified } from "unified";

const prose = unified().use(retextEnglish).use(indefiniteArticle).use(repeatedWords);

export default {
  plugins: [
    remarkFrontmatter,
    remarkGfm,
    consistent,
    recommended,
    headingIncrement,
    noDuplicateHeadingsInSection,
    noHeadingPunctuation,
    [remarkRetext, prose],
  ],
};
