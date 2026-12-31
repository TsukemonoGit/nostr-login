# nl-signin-otp

<!-- Auto Generated Below -->


## Properties

| Property         | Attribute           | Description | Type     | Default     |
| ---------------- | ------------------- | ----------- | -------- | ----------- |
| `description`    | `description`       |             | `string` | `undefined` |
| `descriptionOTP` | `description-o-t-p` |             | `string` | `undefined` |
| `titleLogin`     | `title-login`       |             | `string` | `undefined` |
| `titleLoginOTP`  | `title-login-o-t-p` |             | `string` | `undefined` |


## Events

| Event            | Description | Type                  |
| ---------------- | ----------- | --------------------- |
| `nlCheckLogin`   |             | `CustomEvent<string>` |
| `nlLoginOTPCode` |             | `CustomEvent<string>` |
| `nlLoginOTPUser` |             | `CustomEvent<string>` |


## Dependencies

### Used by

 - [nl-auth](../nl-auth)

### Depends on

- [button-base](../button-base)

### Graph
```mermaid
graph TD;
  nl-signin-otp --> button-base
  nl-auth --> nl-signin-otp
  style nl-signin-otp fill:#f9f,stroke:#333,stroke-width:4px
```

----------------------------------------------

*Built with [StencilJS](https://stenciljs.com/)*
