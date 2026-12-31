# nl-confirm-logout

<!-- Auto Generated Below -->


## Properties

| Property      | Attribute     | Description | Type     | Default     |
| ------------- | ------------- | ----------- | -------- | ----------- |
| `description` | `description` |             | `string` | `undefined` |
| `titleModal`  | `title-modal` |             | `string` | `undefined` |


## Events

| Event            | Description | Type                  |
| ---------------- | ----------- | --------------------- |
| `nlBackUpModal`  |             | `CustomEvent<string>` |
| `nlCloseModal`   |             | `CustomEvent<any>`    |
| `nlLogoutBanner` |             | `CustomEvent<string>` |


## Dependencies

### Used by

 - [nl-auth](../nl-auth)

### Depends on

- [button-base](../button-base)

### Graph
```mermaid
graph TD;
  nl-confirm-logout --> button-base
  nl-auth --> nl-confirm-logout
  style nl-confirm-logout fill:#f9f,stroke:#333,stroke-width:4px
```

----------------------------------------------

*Built with [StencilJS](https://stenciljs.com/)*
