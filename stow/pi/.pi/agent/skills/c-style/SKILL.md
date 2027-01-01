---
name: c-style
description: >
  C coding style and conventions. Use before you review or edit C source.
---

# C Style

- Be consistent with the names `len`, `size`, `cap`, `count`
  - len: the length of a sequence (string)
  - size: the size in bytes of an allocation or object (sizeof object)
  - count: the count of a collection of elements (countof(array))
  - cap: the capacity of a buffer or a collection in terms of their elements (bytes buffers can use "size"`
- **Status and results:** Apply these conventions to status values that project code defines. Preserve external API conventions.
  - **Error code:** Use an enum or integer when callers need to distinguish failure reasons. Name it `err` or `*_err`. Zero means success. Use `if (err)` to test for failure.
  - **Success flag:** Use a `bool` when callers need only a success or failure signal. Name it `ok` or `*_ok`. `true` means success. Use `if (!ok)` to test for failure.
  - **Result struct:** Name it `result` or `*_result`. Include the value and one status field: `ok` or `err`, not both. Use the value only on success unless the API explicitly defines usable partial output.
- Avoid declarations after statements: group declarations at the start of a block for readability. A loop counter declared in the for() initializer is a permitted exception.
- Allow empty `//` trailing comments in consecutive lines for alignment
- Name boolean predicates with an `is_` prefix, for example `is_valid_key`. Verb
  idioms such as `starts_with / ends_with`, `contains / includes` are permitted
  exceptions.
- Avoid long conditionals insided `if (...)`. Prefer assigning an appropriately named predicate first and then test `if (predicate)`.
- Use `sizeof value` and `sizeof(Type)`
- We use the Zig commenting convention with three types of comments:
  1. Normal comments: `// comment`

     ```
     // Calculate the hypotenuse
     c = a*a + b*b;
     c = sqrt(c);
     ```
  2. Doc comments: `/// comment`

     ```
     /// The value of pi
     const float PI = 3.14159;
     ```
  3. Top level comments: `//! comment`

     ```
     #pragma once
     //! This modules defines some stuff

     int frobnicate(int a, int b);
     ```
