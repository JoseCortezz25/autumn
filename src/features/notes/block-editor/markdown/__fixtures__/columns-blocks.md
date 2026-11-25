Every block kind inside a column:

:::: columns
::: column
## Heading in a column

Paragraph with *emphasis*, `code`, ==highlight==, =={blue}color== and ++underline++.
A soft line break, and a hard one  
here.

- bullet
- list
  - nested

3) third
4) fourth

- [ ] task
- [x] done

* [ ] mixed
* plain item

> A quote
> over two lines

> [!callout blue 📌]
> A callout in a column

```ts
const fence = ':::';
```

~~~
:::
~~~

    indented code

![a|240](notacion-image://3f2b8c1e-9a4d-4c2b-8e1f-0a1b2c3d4e5f)

![b](notacion-image://4a3c9d2f-0b5e-4d3c-9f20-1b2c3d4e5f60) ![c](notacion-image://4a3c9d2f-0b5e-4d3c-9f20-1b2c3d4e5f61)

| a | b |
| :- | -: |
| 1 | [[Plan\|the plan]] |

[[Plan|the plan]] and [[Other note]] and https://example.com

[TOC]

~~~notacion-database
7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5
~~~

***

Setext heading
--------------

<div>HTML stays source</div>

[ref]: https://example.com "Reference"
:::
::: {.column width="30%"}
# Second column

Text with a [reference][ref].
:::
::::
