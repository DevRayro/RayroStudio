-- Used only in the isolated, unsaved Windows workspace. Dynamic values are
-- bounded base64 and numeric IDs from a verified Roblox engine read-back.
assert(game.PlaceId == 0, "Rayro needs an empty baseplate")
local rows = {
%%MODELS%%
}
local selected = game:GetService("Selection")

local function valid(item, row)
    if not item or not item:IsA("Accessory") or item.AccessoryType ~= Enum.AccessoryType.Face then return false end
    for _, child in item:GetDescendants() do
        if child:IsA("LuaSourceContainer") then return false end
    end
    local part = item:FindFirstChild("Handle")
    local mesh = part and part:FindFirstChild("Mesh")
    local anchor = part and part:FindFirstChild("FaceCenterAttachment")
    local view = item:FindFirstChild("ThumbnailConfiguration")
    local target = view and view:FindFirstChild("ThumbnailCameraTarget")
    local camera = view and view:FindFirstChild("ThumbnailCameraValue")
    return part and part:IsA("BasePart") and mesh and mesh:IsA("SpecialMesh")
        and anchor and anchor:IsA("Attachment")
        and mesh.MeshId:match("%d+") == row.mesh and mesh.TextureId:match("%d+") == row.image
        and target and target:IsA("ObjectValue") and target.Value == part and camera and camera:IsA("CFrameValue")
end

local function existing(row)
    for _, item in workspace:GetChildren() do
        if valid(item, row) then return item end
    end
end

local function resolve(row)
    local loaded = existing(row)
    if loaded then return loaded end
    local raw = game:GetService("EncodingService"):Base64Decode(buffer.fromstring(row.file))
    local list = game:GetService("SerializationService"):DeserializeInstancesAsync(raw)
    assert(#list == 1 and valid(list[1],row), "Invalid Face Accessory")
    -- The command bar and the plugin can restore an item at the same time.
    -- Recheck after the yielding call before inserting anything.
    local found = existing(row)
    if found and found ~= list[1] then
        list[1]:Destroy()
        return found
    end
    return list[1]
end

local function focus(mask)
    local part = mask.Handle
    local camera = workspace.CurrentCamera
    if camera then
        local center = part.Position + part.CFrame:VectorToWorldSpace(part.Mesh.Offset)
        camera.CFrame = CFrame.lookAt(center + part.CFrame.LookVector * 4.5, center)
        camera.Focus = CFrame.new(center)
    end
    selected:Set({mask})
    assert(selected:Get()[1] == mask, "Selection")
end

local function openMasks()
    local items = {}
    for _, row in rows do
        local mask = resolve(row)
        mask.Parent = workspace
        table.insert(items, mask)
    end
    focus(items[1])
    print("RAYRO_FACE_SELECTED")
end
