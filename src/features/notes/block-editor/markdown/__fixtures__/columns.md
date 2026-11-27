# Columns

The canonical form:

:::: columns
::: column
Left text
:::
::: column
Right text
:::
::::

Pandoc's lenient forms, with blank lines between the fences:

::: {.columns}

::: {.column width="40%"}
Narrow side
:::

:::: column
Wide side with **bold** and a [[Plan]] link
::::

:::

Three columns with widths:

::::: columns
:::{.column width="25%"}
One
:::
::: { .column width=50% }
Two
:::
::: column
Three
:::
:::::
Right after the layout.

::::columns
:::column

Blank lines inside a column


stay as they are.

:::
::: column
:::
::::
