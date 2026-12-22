-- Work on a disconnected copy only. Never open a purchase or save dialog here.
local function inspectAccessory(source)
    local result = {}
    if not source or not source:IsA("Accessory") then return result end
    for _, child in source:GetDescendants() do
        if child:IsA("LuaSourceContainer") then
            result.fileError="SCRIPT"
            return result
        end
    end
    local item = source:Clone()
    item.AccessoryType = Enum.AccessoryType.Face
    for _, name in {"RayroId","RayroGroup","RayroAssetId"} do item:SetAttribute(name,nil) end
    -- The Roblox engine writes and reads the binary. Never construct RBXM by hand.
    local point = "SERIALIZE"
    local ok = pcall(function()
        local service = game:GetService("SerializationService")
        local payload = service:SerializeInstancesAsync({item})
        point = "LENGTH"
        assert(buffer.len(payload) > 32 and buffer.len(payload) <= 98304)
        point = "READ"
        local objects = service:DeserializeInstancesAsync(payload)
        local restored = objects[1]
        point = "ACCESSORY"
        assert(#objects == 1 and restored:IsA("Accessory"))
        assert(restored.Name == item.Name and restored.AccessoryType == Enum.AccessoryType.Face)
        point = "HANDLE"
        local a,b = restored.Handle,item.Handle
        assert(a.Mesh.MeshId == b.Mesh.MeshId and a.Mesh.TextureId == b.Mesh.TextureId)
        assert(a.Mesh.Scale == b.Mesh.Scale and a.Mesh.Offset == b.Mesh.Offset)
        assert(a.FaceCenterAttachment.CFrame:FuzzyEq(b.FaceCenterAttachment.CFrame,0.0001))
        point = "CAMERA"
        local view = restored.ThumbnailConfiguration
        assert(view.ThumbnailCameraTarget.Value == a)
        assert(view.ThumbnailCameraValue.Value:FuzzyEq(item.ThumbnailConfiguration.ThumbnailCameraValue.Value,0.0001))
        point = "ENCODE"
        result.file = buffer.tostring(game:GetService("EncodingService"):Base64Encode(payload))
        result.length = buffer.len(payload)
        result.camera = {view.ThumbnailCameraValue.Value:GetComponents()}
        restored:Destroy()
    end)
    if not ok then result.fileError=point end

    -- Some engine versions restrict this method to Studio or in-experience creation.
    -- The diagnostic is independent from RBXM export and from Marketplace moderation.
    local completed = false
    local operation = task.spawn(function()
        local pass, valid, issues = pcall(function()
            return game:GetService("AvatarCreationService"):ValidateUGCAccessoryAsync(nil,item,Enum.AccessoryType.Face)
        end)
        if pass and typeof(valid) == "boolean" then
            result.validator = valid and "passed" or "check"
            if typeof(issues)=="table" then
                local hints={}
                for _,reason in issues do
                    if #hints==5 then break end
                    if typeof(reason)=="string" then
                        table.insert(hints, string.sub(reason,1,260))
                    end
                end
                if #hints>0 then result.hints=hints end
            end
        else
            result.validator = "unsupported"
        end
        completed = true
    end)
    local start = os.clock()
    while not completed and os.clock()-start < 18 do task.wait(0.1) end
    if not completed then
        pcall(task.cancel,operation)
        result.validator = "timeout"
    end
    item:Destroy()
    return result
end
