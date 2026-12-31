# nl-confirm-logout

<!-- Auto Generated Below -->


## Properties

| Property      | Attribute     | Description | Type     | Default                                                                                                                                                      |
| ------------- | ------------- | ----------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `description` | `description` |             | `string` | `'Your profile key will be removed from this browser when you log out. Make sure you have saved it somewhere safe, or you may lose access to your profile.'` |
| `titleModal`  | `title-modal` |             | `string` | `'Delete keys?'`                                                                                                                                             |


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
