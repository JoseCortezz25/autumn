Text that is no column layout stays text.

A stray fence:

:::

A column outside a layout:

::: column
text
:::

Nested layouts:

:::: columns
::: column
::: columns
inner
:::
:::
::: column
b
:::
::::

An unclosed layout:

:::: columns
::: column
a
:::
::: column
b
:::

One column only:

:::: columns
::: column
alone
:::
::::

Six columns:

::::::: columns
::: column
1
:::
::: column
2
:::
::: column
3
:::
::: column
4
:::
::: column
5
:::
::: column
6
:::
:::::::

Another class or attribute:

::: {.columns .wide}
::: column
a
:::
::: column
b
:::
:::

:::: columns
::: {.column width="5cm"}
a
:::
::: column
b
:::
::::

An indented fence:

 :::: columns
::: column
a
:::
::: column
b
:::
::::

Fences inside code:

```
:::: columns
::: column
a
:::
::: column
b
:::
::::
```

A layout inside a quote:

> :::: columns
> ::: column
> a
> :::
> ::: column
> b
> :::
> ::::

Not at the start of a block:

Text right above
:::: columns
::: column
a
:::
::: column
b
:::
::::

A column that never closes:

:::: columns
::: column
a
::: column
```
:::
