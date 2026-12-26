# UI component provenance

The Button, Card, Badge, Input, Textarea, NativeSelect, Table, Label, Separator and Alert primitives in
`index.jsx` are adapted from [shadcn/ui](https://github.com/shadcn-ui/ui), MIT,
using the [new-york source registry](https://ui.shadcn.com/r/styles/new-york/button.json),
[Native Select](https://ui.shadcn.com/docs/components/native-select), and
[Separator](https://ui.shadcn.com/docs/components/separator).

The client uses the host's React, native controls and semantic theme tokens.
Tailwind preflight is disabled and styles are scoped to `.dsc-ui`. Local
disclosures keep hidden forms mounted and track the expanded state. The bundle
omits Radix, Base UI and React. See THIRD_PARTY_NOTICES.md for dependencies.

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
